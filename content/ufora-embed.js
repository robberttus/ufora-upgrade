(() => {
  'use strict';

  const url = new URL(window.location.href);
  const path = url.pathname;

  // Niet ingrijpen bij iCal-feeds, API-calls, losse events of instellingen
  if (/\/d2l\/le\/calendar\/(feed|api|settings|import|export)/i.test(path)) {
    return;
  }
  if (/\/d2l\/le\/calendar\/\d+\/(event|settings|import|export)/i.test(path)) {
    return;
  }

  // Enkel de hoofdpagina / weergaven van de Ufora-agenda insluiten
  const isCalendarMainView = /^\/d2l\/le\/calendar(\/\d+)?(\/home(\/[a-z]+)?)?\/?$/i.test(path);
  if (!isCalendarMainView) {
    return;
  }

  const EXTENSION_ORIGIN = new URL(chrome.runtime.getURL('')).origin;
  const STYLE_ID = 'ufora-plus-embed-css';
  const HOST_ID = 'ufora-plus-embed-host';
  const PILL_ID = 'ufora-plus-return-pill';
  const MODAL_HOST_ID = 'ufora-plus-event-modal-host';
  const ACTIVE_CLASS = 'ufora-plus-active';
  const HIDDEN_CLASS = 'ufora-plus-hidden-content';

  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'LINK',
    'META',
    'NOSCRIPT',
    'TEMPLATE',
  ]);

  let isEnabled = true;
  let showingNative = url.searchParams.get('ufora_native') === '1';
  let embedHost = null;
  let embedIframe = null;
  let reportedContentHeight = 0;
  let headerResizeObserver = null;
  let observedHeader = null;
  let domObserver = null;

  function injectBaseStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      html.${ACTIVE_CLASS} .${HIDDEN_CLASS},
      html.${ACTIVE_CLASS} .d2l-page-main,
      html.${ACTIVE_CLASS} .d2l-twopanelselector-wrapper,
      html.${ACTIVE_CLASS} .d2l-calendar-container,
      html.${ACTIVE_CLASS} .d2l-page-footer,
      html.${ACTIVE_CLASS} body > footer {
        display: none !important;
      }

      html.${ACTIVE_CLASS} {
        margin: 0 !important;
        padding: 0 !important;
        height: auto !important;
        min-height: 100% !important;
        overflow-x: hidden !important;
        overflow-y: auto !important;
        background: #ffffff !important;
      }

      html.${ACTIVE_CLASS} body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        max-width: none !important;
        height: auto !important;
        min-height: 100% !important;
        background: #ffffff !important;
        overflow: visible !important;
      }

      html.${ACTIVE_CLASS} .ufora-plus-header-branch {
        margin-bottom: 0 !important;
        padding-bottom: 0 !important;
      }

      #${HOST_ID} {
        position: relative !important;
        z-index: 1 !important;
        display: block !important;
        width: 100% !important;
        max-width: none !important;
        min-height: 460px !important;
        margin: 0 !important;
        padding: 0 !important;
        border: 0 !important;
        background: #ffffff !important;
        overflow: hidden !important;
        box-sizing: border-box !important;
      }

      #${HOST_ID}.ufora-plus-hidden {
        display: none !important;
      }

      #${HOST_ID} iframe {
        display: block !important;
        width: 100% !important;
        height: 100% !important;
        border: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function findHeaderElement() {
    return (
      document.querySelector('header') ||
      document.querySelector('d2l-navigation') ||
      document.querySelector('.d2l-navigation-s') ||
      document.querySelector('[role="banner"]')
    );
  }

  function isProtectedOverlay(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.id === HOST_ID || el.id === PILL_ID || el.id === MODAL_HOST_ID) return true;
    const tag = el.tagName.toLowerCase();
    if (
      tag.includes('dialog') ||
      tag.includes('toast') ||
      tag.includes('tooltip') ||
      tag.includes('dropdown') ||
      tag === 'd2l-skip-nav'
    ) {
      return true;
    }
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'dialog' || role === 'alertdialog' || role === 'status') {
      return true;
    }
    return false;
  }

  /**
   * Verbergt álle originele agenda-onderdelen van Brightspace (inclusief de
   * knoppenbalk "Agenda | Dag | Week | Maand | Lijst", de mini-kalender en "Taken"),
   * maar laat de Ufora-header zelf (inclusief zijn menu's en dropdowns) volledig intact.
   */
  function hideEverythingOutsideHeader(headerEl) {
    if (!headerEl || !document.body) return null;

    // Loop omhoog van de header tot directe child van <body>
    // en verberg op elk niveau alle broer/zus-elementen die de agenda-inhoud bevatten.
    let current = headerEl;
    while (current && current !== document.body && current.parentElement) {
      const parent = current.parentElement;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === current) continue;
        if (isProtectedOverlay(sibling)) continue;
        sibling.classList.add(HIDDEN_CLASS);
      }
      if (parent === document.body) {
        return current; // Directe top-level header-container in <body>
      }
      current = parent;
    }
    return null;
  }

  function updateHostHeight() {
    if (!embedHost || embedHost.classList.contains('ufora-plus-hidden')) return;

    const headerEl = findHeaderElement();
    const hostTop = Math.max(0, Math.round(embedHost.getBoundingClientRect().top + window.scrollY));
    const headerBottom = headerEl
      ? Math.max(0, Math.round(headerEl.getBoundingClientRect().bottom + window.scrollY))
      : 0;
    const topOffset = Math.max(hostTop, headerBottom);

    // Zorg dat het iframe altijd zijn volledige eigen inhoudshoogte krijgt (0 interne scrollbars!)
    // en minstens de resterende schermhoogte vult. Enkel de pagina zelf scrollt dus indien nodig.
    const minViewportHeight = Math.max(460, window.innerHeight - topOffset);
    const targetHeight =
      reportedContentHeight > 0
        ? Math.max(minViewportHeight, reportedContentHeight)
        : minViewportHeight;
    embedHost.style.height = `${targetHeight}px`;
  }

  function watchHeaderSize() {
    const headerEl = findHeaderElement();
    if (!headerEl || headerEl === observedHeader) return;

    if (headerResizeObserver) {
      headerResizeObserver.disconnect();
    }
    observedHeader = headerEl;

    if (typeof ResizeObserver !== 'undefined') {
      headerResizeObserver = new ResizeObserver(() => {
        updateHostHeight();
      });
      headerResizeObserver.observe(headerEl);
    }
  }

  function ensureMounted() {
    if (!document.body) return false;

    if (!embedHost) {
      embedHost = document.createElement('section');
      embedHost.id = HOST_ID;
      embedHost.setAttribute('aria-label', 'TimeEdit Lessenrooster');

      embedIframe = document.createElement('iframe');
      embedIframe.src = chrome.runtime.getURL('schedule.html?embedded=1');
      embedIframe.title = 'TimeEdit Lessenrooster';
      embedIframe.setAttribute('scrolling', 'no');
      embedIframe.setAttribute('allow', 'clipboard-write');
      embedHost.appendChild(embedIframe);
    }

    const headerEl = findHeaderElement();
    if (headerEl) {
      const topHeaderBranch = hideEverythingOutsideHeader(headerEl);
      if (topHeaderBranch && topHeaderBranch.parentNode === document.body) {
        topHeaderBranch.classList.add('ufora-plus-header-branch');
        // Plaats ons venster als directe child van <body>, vlak onder de volledige Ufora-header,
        // zodat het altijd 100% van de paginabreedte inneemt (nooit in een halve Brightspace-kolom).
        if (embedHost.parentNode !== document.body || topHeaderBranch.nextSibling !== embedHost) {
          document.body.insertBefore(embedHost, topHeaderBranch.nextSibling);
        }
        watchHeaderSize();
        updateHostHeight();
        return true;
      }
    }

    if (!embedHost.parentNode) {
      document.body.appendChild(embedHost);
      updateHostHeight();
    }
    return false;
  }

  function removeReturnPill() {
    const pill = document.getElementById(PILL_ID);
    if (pill && pill.parentNode) {
      pill.parentNode.removeChild(pill);
    }
  }

  function showReturnPill() {
    if (!document.body || document.getElementById(PILL_ID)) return;

    const pillHost = document.createElement('div');
    pillHost.id = PILL_ID;
    pillHost.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;';
    const shadow = pillHost.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `
      <style>
        button {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 10px 16px;
          border: none;
          border-radius: 999px;
          background: #1e64c8;
          color: #ffffff;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
          transition: transform 0.15s ease, background 0.15s ease;
        }
        button:hover {
          background: #164fa1;
          transform: translateY(-1px);
        }
      </style>
      <button type="button">← Terug naar TimeEdit-rooster</button>
    `;

    shadow.querySelector('button').addEventListener('click', () => {
      showingNative = false;
      applyViewState();
    });

    document.body.appendChild(pillHost);
  }

  function applyViewState() {
    const shouldEmbed = isEnabled && !showingNative;

    if (shouldEmbed) {
      injectBaseStyles();
      document.documentElement.classList.add(ACTIVE_CLASS);
      removeReturnPill();

      if (document.body) {
        ensureMounted();
        if (embedHost) {
          embedHost.classList.remove('ufora-plus-hidden');
          updateHostHeight();
        }
      }
    } else {
      document.documentElement.classList.remove(ACTIVE_CLASS);
      if (embedHost) {
        embedHost.classList.add('ufora-plus-hidden');
      }
      if (isEnabled && showingNative && document.body) {
        showReturnPill();
      } else {
        removeReturnPill();
      }
    }
  }

  // Haal Ufora-agenda-items same-origin op (deelt gegarandeerd alle Ufora-sessiecookies)
  async function syncUforaSameOrigin() {
    try {
      const getJson = async (relUrl) => {
        const res = await fetch(relUrl, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return { ok: false, status: res.status };
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('json')) return { ok: false, status: 401 };
        return { ok: true, status: res.status, data: await res.json() };
      };

      const fetchPaged = async (initialUrl) => {
        const items = [];
        let next = initialUrl;
        let page = 0;
        while (next && page < 15) {
          page++;
          const r = await getJson(next);
          if (!r.ok) return { ok: false, status: r.status, items };
          if (Array.isArray(r.data)) {
            items.push(...r.data);
            break;
          }
          if (Array.isArray(r.data?.Objects)) {
            items.push(...r.data.Objects);
            next = r.data.Next || null;
          } else if (Array.isArray(r.data?.Items)) {
            items.push(...r.data.Items);
            const bm = r.data.PagingInfo?.HasMoreItems ? r.data.PagingInfo?.Bookmark : null;
            if (bm) {
              const u = new URL(initialUrl, window.location.origin);
              u.searchParams.set('bookmark', bm);
              next = u.pathname + u.search;
            } else {
              next = null;
            }
          } else {
            break;
          }
        }
        return { ok: true, items };
      };

      let leVer = '1.67';
      let lpVer = '1.43';
      const vRes = await getJson('/d2l/api/versions/');
      if (vRes.ok && Array.isArray(vRes.data)) {
        leVer = vRes.data.find((v) => v.ProductCode === 'le')?.LatestVersion || leVer;
        lpVer = vRes.data.find((v) => v.ProductCode === 'lp')?.LatestVersion || lpVer;
      }

      const now = new Date();
      const startIso = new Date(now.getTime() - 35 * 86400000).toISOString();
      const endIso = new Date(now.getTime() + 365 * 86400000).toISOString();
      const qs = `startDateTime=${encodeURIComponent(startIso)}&endDateTime=${encodeURIComponent(endIso)}`;

      const directRes = await fetchPaged(`/d2l/api/le/${leVer}/calendar/events/myEvents/?${qs}`);
      let rawItems = directRes.ok ? directRes.items : [];
      const orgUnitNameMap = {};

      const needEnrollments =
        (!directRes.ok && directRes.status === 400) ||
        (directRes.ok && rawItems.length === 0) ||
        rawItems.some((ev) => ev?.OrgUnitId && !ev?.OrgUnitName);

      if (needEnrollments) {
        const enrRes = await fetchPaged(
          `/d2l/api/lp/${lpVer}/enrollments/myenrollments/?isActive=true`
        );
        const ids = [];
        if (enrRes.ok) {
          for (const item of enrRes.items) {
            const ou = item?.OrgUnit;
            if (ou?.Id) {
              ids.push(ou.Id);
              if (ou.Name) orgUnitNameMap[ou.Id] = ou.Name;
            }
          }
        }
        if (((!directRes.ok && directRes.status === 400) || rawItems.length === 0) && ids.length > 0) {
          for (let i = 0; i < ids.length; i += 50) {
            const chunk = ids.slice(i, i + 50).join(',');
            const cRes = await fetchPaged(
              `/d2l/api/le/${leVer}/calendar/events/myEvents/?orgUnitIdsCSV=${chunk}&${qs}`
            );
            if (cRes.ok) rawItems.push(...cRes.items);
          }
        }
      }

      chrome.runtime.sendMessage({
        type: 'STORE_RAW_UFORA_EVENTS',
        rawItems,
        orgUnitNameMap,
      });
    } catch {
      // Stille fallback: TimeEdit-rooster blijft altijd gewoon werken
    }
  }

  function startDomMounting() {
    applyViewState();

    // Observeer terwijl Brightspace de header en kalendercomponenten laadt
    if (document.body && typeof MutationObserver !== 'undefined') {
      domObserver = new MutationObserver(() => {
        if (isEnabled && !showingNative) {
          ensureMounted();
        }
      });
      domObserver.observe(document.body, { childList: true, subtree: true });

      setTimeout(() => {
        if (domObserver) {
          domObserver.disconnect();
          domObserver = null;
        }
        if (isEnabled && !showingNative) {
          ensureMounted();
          updateHostHeight();
        }
      }, 6000);
    }

    window.addEventListener('resize', updateHostHeight);
    window.addEventListener('load', () => {
      if (isEnabled && !showingNative) {
        ensureMounted();
      }
      setTimeout(updateHostHeight, 120);
      setTimeout(updateHostHeight, 500);
    });

    // Synchroniseer Ufora-agenda-items en deadlines stil op de achtergrond
    syncUforaSameOrigin();
  }

  /* ==========================================================================
     Volledige-pagina lesdetails-popup (over de hele Ufora-pagina heen)
     ========================================================================== */

  let modalEscHandler = null;

  function closeFullPageEventModal() {
    const existing = document.getElementById(MODAL_HOST_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
    if (modalEscHandler) {
      document.removeEventListener('keydown', modalEscHandler);
      modalEscHandler = null;
    }
  }

  function openFullPageEventModal(payload) {
    if (!payload || !document.body) return;
    closeFullPageEventModal();

    const isDark = payload.theme === 'dark';
    const host = document.createElement('div');
    host.id = MODAL_HOST_ID;
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const bg = isDark ? '#131a27' : '#ffffff';
    const surfaceSubtle = isDark ? '#1a2335' : '#f1f5f9';
    const border = isDark ? '#253147' : '#e2e8f0';
    const text = isDark ? '#f1f5f9' : '#0f172a';
    const textSecondary = isDark ? '#cbd5e1' : '#475569';
    const textMuted = isDark ? '#94a3b8' : '#64748b';
    const accent = payload.accentColor || '#1e64c8';

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .backdrop {
          position: fixed;
          inset: 0;
          background: rgba(15, 23, 42, 0.48);
          backdrop-filter: blur(2px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
          font-size: 14px;
          line-height: 1.45;
          color: ${text};
        }
        .card {
          width: 100%;
          max-width: 470px;
          max-height: 88vh;
          background: ${bg};
          border: 1px solid ${border};
          border-radius: 16px;
          box-shadow: 0 24px 60px rgba(15, 23, 42, 0.28);
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }
        .accent {
          height: 6px;
          background: ${accent};
          flex-shrink: 0;
        }
        .header {
          padding: 18px 20px 12px;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }
        .meta {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-bottom: 6px;
        }
        .pill {
          font-size: 11.5px;
          font-weight: 700;
          padding: 2px 8px;
          border-radius: 6px;
          background: ${surfaceSubtle};
          color: ${textSecondary};
        }
        .pill.ufora {
          background: ${isDark ? 'rgba(77,143,240,0.18)' : '#e8f0fe'};
          color: ${isDark ? '#6ca3f5' : '#1e64c8'};
        }
        .pill.deadline {
          background: ${isDark ? 'rgba(225,29,72,0.22)' : '#fff1f2'};
          color: ${isDark ? '#ffe4e6' : '#881337'};
        }
        h2 {
          margin: 0;
          font-size: 18px;
          font-weight: 750;
          line-height: 1.3;
          letter-spacing: -0.015em;
          color: ${text};
        }
        .close {
          border: none;
          background: transparent;
          color: ${textMuted};
          font-size: 24px;
          line-height: 1;
          cursor: pointer;
          padding: 2px 6px;
          border-radius: 6px;
          flex-shrink: 0;
        }
        .close:hover {
          background: ${surfaceSubtle};
          color: ${text};
        }
        .body {
          padding: 4px 20px 22px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .row {
          display: flex;
          align-items: flex-start;
          gap: 12px;
        }
        .icon {
          width: 18px;
          height: 18px;
          flex-shrink: 0;
          color: ${textMuted};
          margin-top: 2px;
        }
        .main-text {
          font-weight: 600;
          color: ${text};
        }
        .sub-text {
          font-size: 13px;
          color: ${textSecondary};
          font-variant-numeric: tabular-nums;
        }
        .desc {
          font-size: 13.5px;
          color: ${textSecondary};
          white-space: pre-wrap;
          word-break: break-word;
          line-height: 1.55;
        }
        .actions {
          margin-top: 4px;
          padding-top: 12px;
          border-top: 1px solid ${border};
          display: flex;
          justify-content: flex-end;
        }
        .btn-primary {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 9px 15px;
          border-radius: 10px;
          background: #1e64c8;
          color: #ffffff;
          font-size: 13.5px;
          font-weight: 600;
          text-decoration: none;
        }
        .btn-primary:hover { background: #1752a6; }
        .hidden { display: none !important; }
      </style>
      <div class="backdrop" role="dialog" aria-modal="true">
        <div class="card">
          <div class="accent"></div>
          <div class="header">
            <div>
              <div class="meta"></div>
              <h2 class="title"></h2>
            </div>
            <button class="close" type="button" aria-label="Sluiten">×</button>
          </div>
          <div class="body">
            <div class="row">
              <svg class="icon" viewBox="0 0 20 20" fill="none">
                <circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.6"/>
                <path d="M10 6v4.2l2.8 1.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              </svg>
              <div>
                <div class="main-text date-text"></div>
                <div class="sub-text time-text"></div>
              </div>
            </div>
            <div class="row loc-row hidden">
              <svg class="icon" viewBox="0 0 20 20" fill="none">
                <path d="M10 17.5s5.5-4.7 5.5-9a5.5 5.5 0 1 0-11 0c0 4.3 5.5 9 5.5 9Z" stroke="currentColor" stroke-width="1.6"/>
                <circle cx="10" cy="8.5" r="2" stroke="currentColor" stroke-width="1.6"/>
              </svg>
              <div class="main-text loc-text"></div>
            </div>
            <div class="row desc-row hidden">
              <svg class="icon" viewBox="0 0 20 20" fill="none">
                <path d="M4 5.5h12M4 10h12M4 14.5h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
              </svg>
              <div class="desc desc-text"></div>
            </div>
            <div class="actions hidden">
              <a class="btn-primary ufora-link" href="#" target="_blank" rel="noopener noreferrer">Open in Ufora ↗</a>
            </div>
          </div>
        </div>
      </div>
    `;

    const metaEl = shadow.querySelector('.meta');
    const addPill = (label, cls = '') => {
      if (!label) return;
      const span = document.createElement('span');
      span.className = cls ? `pill ${cls}` : 'pill';
      span.textContent = label;
      metaEl.appendChild(span);
    };

    if (payload.isUfora) addPill('Ufora', 'ufora');
    if (payload.courseCode) addPill(payload.courseCode);
    if (payload.activityType) addPill(payload.activityType, payload.isDeadline ? 'deadline' : '');
    if (Array.isArray(payload.extraTags)) {
      for (const t of payload.extraTags) addPill(t);
    }

    shadow.querySelector('.title').textContent = payload.title || 'Les';
    shadow.querySelector('.date-text').textContent = payload.dateText || '';
    shadow.querySelector('.time-text').textContent = payload.timeText || '';

    if (payload.location) {
      shadow.querySelector('.loc-row').classList.remove('hidden');
      shadow.querySelector('.loc-text').textContent = payload.location;
    }

    if (payload.description) {
      shadow.querySelector('.desc-row').classList.remove('hidden');
      shadow.querySelector('.desc-text').textContent = payload.description;
    }

    if (payload.uforaLink) {
      try {
        const parsed = new URL(payload.uforaLink);
        if (parsed.hostname === 'ufora.ugent.be') {
          shadow.querySelector('.ufora-link').href = parsed.toString();
          shadow.querySelector('.actions').classList.remove('hidden');
        }
      } catch {
        // Negeer ongeldige link
      }
    }

    const backdrop = shadow.querySelector('.backdrop');
    shadow.querySelector('.close').addEventListener('click', closeFullPageEventModal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeFullPageEventModal();
    });

    modalEscHandler = (e) => {
      if (e.key === 'Escape') closeFullPageEventModal();
    };
    document.addEventListener('keydown', modalEscHandler);

    document.body.appendChild(host);
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== EXTENSION_ORIGIN) return;
    if (event.data?.type === 'UFORA_PLUS_SHOW_NATIVE') {
      closeFullPageEventModal();
      showingNative = true;
      applyViewState();
    } else if (event.data?.type === 'UFORA_PLUS_SYNC_UFORA') {
      syncUforaSameOrigin();
    } else if (event.data?.type === 'UFORA_PLUS_OPEN_EVENT_MODAL') {
      openFullPageEventModal(event.data.payload);
    } else if (event.data?.type === 'UFORA_PLUS_CLOSE_EVENT_MODAL') {
      closeFullPageEventModal();
    } else if (event.data?.type === 'UFORA_PLUS_HEIGHT') {
      const nextH = Math.ceil(Number(event.data.height) || 0);
      if (nextH > 0 && Math.abs(nextH - reportedContentHeight) >= 2) {
        reportedContentHeight = nextH;
        updateHostHeight();
      }
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.enabled) {
      isEnabled = changes.enabled.newValue !== false;
      if (isEnabled) showingNative = false;
      applyViewState();
    }
  });

  if (!showingNative) {
    injectBaseStyles();
    document.documentElement.classList.add(ACTIVE_CLASS);
  }

  chrome.storage.local.get(['enabled'], (data) => {
    isEnabled = chrome.runtime.lastError ? true : data.enabled !== false;
    if (document.readyState === 'loading') {
      applyViewState();
      document.addEventListener('DOMContentLoaded', startDomMounting, { once: true });
    } else {
      startDomMounting();
    }
  });
})();
