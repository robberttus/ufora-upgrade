(() => {
  'use strict';

  let currentSavedUrl = null;
  let dismissedUrl = null;
  let activeDetectedUrl = null;
  let bannerHost = null;
  let guideBarHost = null;
  let scanTimer = null;

  let isAutoConnect = false;
  let autoConnecting = false;
  let autoConnectDone = false;
  const triedAutoUrls = new Set();
  const autoActionState = new Map(); // key -> { count, lastAt }

  function reportProgress(status, needsUserAction = false) {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.runtime.sendMessage({
        type: 'AUTO_CONNECT_PROGRESS',
        status,
        needsUserAction,
      });
    } catch {
      // Negeer
    }
  }

  const ICS_URL_REGEX = /(?:https?|webcals?):\/\/[^\s"'<>]+\.ics(?:\?[^\s"'<>]*)?/i;
  const WEBCAL_URL_REGEX = /webcals?:\/\/[^\s"'<>]+/i;

  function normalizeCandidate(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^webcals?:\/\//i.test(trimmed)) {
      return trimmed.replace(/^webcals?:\/\//i, 'https://');
    }
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    return null;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findIcalUrlOnPage(requireVisible = false) {
    // 1. Controleer inputs & textareas (TimeEdit "Abonneren"-venster zet de link hierin)
    const inputs = document.querySelectorAll('input, textarea');
    for (const el of inputs) {
      if (requireVisible && !isElementVisible(el)) continue;
      const val = (el.value || '').trim();
      if (!val) continue;
      if (ICS_URL_REGEX.test(val) || WEBCAL_URL_REGEX.test(val)) {
        const match = val.match(ICS_URL_REGEX) || val.match(WEBCAL_URL_REGEX);
        if (match) {
          return { url: normalizeCandidate(match[0]), confidence: 'high' };
        }
      }
    }

    // 2. Controleer directe links (<a href="...ics"> of webcal://)
    const links = document.querySelectorAll('a[href]');
    for (const a of links) {
      if (requireVisible && !isElementVisible(a)) continue;
      const href = a.getAttribute('href') || '';
      if (/\.ics(\?|$)/i.test(href) || /^webcals?:\/\//i.test(href)) {
        try {
          const resolved = /^webcals?:\/\//i.test(href)
            ? href.replace(/^webcals?:\/\//i, 'https://')
            : new URL(href, window.location.href).toString();
          return { url: resolved, confidence: 'high' };
        } catch {
          // Negeer ongeldige href
        }
      }
    }

    // 3. Als Oasis een directe link naar TimeEdit-rooster (ri*.html) toont
    if (/oasis\.ugent\.be$/i.test(window.location.hostname)) {
      for (const a of links) {
        if (requireVisible && !isElementVisible(a)) continue;
        const href = a.getAttribute('href') || '';
        if (/timeedit\.net.*\/ri[^/]*\.html?/i.test(href)) {
          try {
            const u = new URL(href, window.location.href);
            u.pathname = u.pathname.replace(/\.html?$/i, '.ics');
            return { url: u.toString(), confidence: 'high', fallbackPage: href };
          } catch {
            // Negeer
          }
        }
      }
    }

    // 4. Op een TimeEdit-roosterpagina (ri*.html): bied .ics-variant aan
    if (/timeedit\.net$/i.test(window.location.hostname)) {
      if (/\/ri[^/]*\.html?$/i.test(window.location.pathname)) {
        const icsUrl = new URL(window.location.href);
        icsUrl.pathname = icsUrl.pathname.replace(/\.html?$/i, '.ics');
        return { url: icsUrl.toString(), confidence: 'medium' };
      }
    }

    return null;
  }

  /* ==========================================================================
     Begeleide koppelbalk (enkel zichtbaar in het automatische koppelvenster)
     ========================================================================== */

  function showGuideBar(message, state = 'info') {
    if (!document.body) return;
    if (!guideBarHost) {
      guideBarHost = document.createElement('div');
      guideBarHost.id = 'ufora-plus-autoconnect-bar';
      guideBarHost.style.cssText =
        'position:fixed;top:0;left:0;right:0;z-index:2147483647;';
      const shadow = guideBarHost.attachShadow({ mode: 'closed' });
      shadow.innerHTML = `
        <style>
          .bar {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
            padding: 10px 18px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 13.5px;
            font-weight: 600;
            color: #ffffff;
            background: #1e64c8;
            box-shadow: 0 4px 16px rgba(15, 23, 42, 0.22);
          }
          .bar.success { background: #15803d; }
          .bar.working { background: #1752a6; }
          .dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: #ffd200;
            flex-shrink: 0;
          }
          .bar.success .dot { background: #86efac; }
        </style>
        <div class="bar"><span class="dot"></span><span class="msg"></span></div>
      `;
      guideBarHost._barEl = shadow.querySelector('.bar');
      guideBarHost._msgEl = shadow.querySelector('.msg');
      document.body.appendChild(guideBarHost);
    }
    guideBarHost._barEl.className = `bar ${state}`;
    guideBarHost._msgEl.textContent = message;
  }

  function triggerReliableClick(el) {
    const clickable =
      el.closest('a, button, [role="button"], input[type="button"], input[type="submit"], li') || el;

    // Houd <a href="http..."> in hetzelfde achtergrondtabblad (voorkom target="_blank")
    if (
      clickable.tagName === 'A' &&
      clickable.href &&
      /^https?:\/\//i.test(clickable.href) &&
      !clickable.getAttribute('href')?.startsWith('#')
    ) {
      const targetAttr = (clickable.getAttribute('target') || '').toLowerCase();
      if (targetAttr === '_blank') {
        window.location.href = clickable.href;
        return;
      }
    }

    // Eén zuivere klik op het eigenlijke klikbare element (voorkomt dubbel open/dicht-toggelen)
    if (typeof clickable.click === 'function') {
      clickable.click();
    } else {
      clickable.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      );
    }
  }

  /**
   * Zoekt het meest specifieke (binnenste) zichtbare element op tekst/selector
   * en klikt erop met slimme herhaalpoging (max 4x met 1,5s pauze).
   */
  function tryAutoClickBest({ directSelector = null, textRegex = null, maxTextLen = 42, actionKey }) {
    const now = Date.now();
    const prev = autoActionState.get(actionKey) || { count: 0, lastAt: 0 };
    if (prev.count >= 4 || now - prev.lastAt < 1400) {
      return false;
    }

    // 1. Probeer eerst een directe CSS-selector indien opgegeven
    if (directSelector) {
      const directMatches = document.querySelectorAll(directSelector);
      for (const el of directMatches) {
        if (!isElementVisible(el)) continue;
        autoActionState.set(actionKey, { count: prev.count + 1, lastAt: now });
        triggerReliableClick(el);
        return true;
      }
    }

    if (!textRegex) return false;

    // 2. Zoek alle zichtbare kandidaten en kies het binnenste/meest specifieke element
    const candidates = [];
    const elements = document.querySelectorAll(
      'a, button, [role="button"], input[type="button"], input[type="submit"], li, span, div, h2, h3, td'
    );

    for (const el of elements) {
      if (!isElementVisible(el)) continue;
      const descCount = el.querySelectorAll('*').length;
      if (descCount > 8) continue;

      const rawText =
        el.tagName === 'INPUT'
          ? el.value || ''
          : el.textContent || el.getAttribute('title') || el.getAttribute('aria-label') || '';
      const text = rawText.replace(/\s+/g, ' ').trim();
      if (!text || text.length > maxTextLen || !textRegex.test(text)) continue;

      const isNativeInteractive = Boolean(
        el.matches('a, button, [role="button"], input') ||
          el.closest('a, button, [role="button"]')
      );
      candidates.push({ el, descCount, textLen: text.length, isNativeInteractive });
    }

    if (candidates.length === 0) return false;

    // Sorteer: binnenste element (minste child-elementen) en kortste exacte tekst eerst
    candidates.sort((a, b) => {
      if (a.descCount !== b.descCount) return a.descCount - b.descCount;
      if (a.textLen !== b.textLen) return a.textLen - b.textLen;
      return Number(b.isNativeInteractive) - Number(a.isNativeInteractive);
    });

    autoActionState.set(actionKey, { count: prev.count + 1, lastAt: now });
    triggerReliableClick(candidates[0].el);
    return true;
  }

  function findSubscribeTimeSelect() {
    const selects = document.querySelectorAll('select');
    for (const sel of selects) {
      if (!isElementVisible(sel)) continue;
      const options = Array.from(sel.options || []);
      const yearOpt = options.find((opt) =>
        /12\s*(maand|month)|\+\s*12|volledig|jaar|year/i.test(opt.textContent || '')
      );
      if (yearOpt) {
        return { selectEl: sel, targetOption: yearOpt };
      }
    }
    return null;
  }

  function findVisibleIcalInput() {
    const inputs = document.querySelectorAll('input, textarea');
    for (const el of inputs) {
      if (!isElementVisible(el)) continue;
      const val = (el.value || '').trim();
      if (val && (ICS_URL_REGEX.test(val) || WEBCAL_URL_REGEX.test(val))) {
        return el;
      }
    }
    return null;
  }

  /**
   * Schakelt in het TimeEdit "Abonneren"-venster automatisch de tijdspanne
   * van "Relatief 4 weken" naar "Huidige week +12 maanden" en wacht tot
   * TimeEdit de gegenereerde .ics-link in het tekstveld heeft bijgewerkt.
   * Retourneert true als de +12 maanden URL effectief geladen is.
   */
  function ensureFullYearTimeRange() {
    return new Promise((resolve) => {
      const found = findSubscribeTimeSelect();
      if (!found) {
        resolve(false);
        return;
      }

      const { selectEl, targetOption } = found;
      if (selectEl.value === targetOption.value) {
        resolve(true);
        return;
      }

      const inputBefore = findVisibleIcalInput();
      const oldVal = inputBefore ? inputBefore.value.trim() : '';

      const targetIdx = Array.from(selectEl.options || []).indexOf(targetOption);
      if (targetIdx >= 0) {
        selectEl.selectedIndex = targetIdx;
      }
      // Gebruik de native setter zodat ook React/jQuery/framework-listeners dit oppikken
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        'value'
      )?.set;
      if (nativeSetter) {
        nativeSetter.call(selectEl, targetOption.value);
      } else {
        selectEl.value = targetOption.value;
      }
      targetOption.selected = true;
      selectEl.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
      selectEl.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));

      // Wacht tot TimeEdit de nieuwe 12-maanden .ics-URL in het inputveld plaatst
      let elapsed = 0;
      const timer = setInterval(() => {
        elapsed += 100;
        const inputNow = findVisibleIcalInput();
        const newVal = inputNow ? inputNow.value.trim() : '';
        if (newVal && newVal !== oldVal) {
          clearInterval(timer);
          setTimeout(() => resolve(true), 150);
        } else if (elapsed >= 2500) {
          clearInterval(timer);
          resolve(false);
        }
      }, 100);
    });
  }

  async function attemptAutoConnect() {
    if (!isAutoConnect || autoConnecting || autoConnectDone) return;

    const host = window.location.hostname.toLowerCase();

    // 0. Microsoft-inlogpagina (enkel tijdens actieve auto-connect, raakt geen wachtwoordvelden aan):
    // Geef Microsoft SSO 2,5s om stil door te sturen; als inloggen/2FA nodig is, breng het tabblad
    // naar voren met een duidelijke instructiebalk. Zodra ingelogd gaat alles op TimeEdit vanzelf verder.
    if (host === 'login.microsoftonline.com') {
      if (!autoActionState.has('ms_login_wait')) {
        autoActionState.set('ms_login_wait', { count: 1, lastAt: Date.now() });
        setTimeout(() => {
          if (window.location.hostname.toLowerCase() !== 'login.microsoftonline.com') return;
          const msg =
            'Log hier in met je UGent-account — daarna wordt je rooster automatisch gekoppeld en sluit dit tabblad vanzelf.';
          showGuideBar(msg, 'info');
          reportProgress('Log in met je UGent-account in het geopende tabblad.', true);
        }, 2500);
      }
      return;
    }

    // 1. TimeEdit Authentication-pagina (https://www.timeedit.net/ugent):
    // Klik automatisch op "Sign in with UGent account" (button.auth-config-button)
    // zodat Chrome's bestaande Microsoft SSO-sessie van Ufora stil inlogt.
    if (host === 'www.timeedit.net' || host === 'timeedit.net') {
      const clickedUgentAuth = tryAutoClickBest({
        directSelector: 'button.auth-config-button',
        textRegex: /sign in with ugent|inloggen met ugent|ugent account/i,
        maxTextLen: 48,
        actionKey: 'te_ugent_auth_btn',
      });
      if (clickedUgentAuth) {
        const msg = 'Aanmelden bij TimeEdit...';
        showGuideBar(msg, 'working');
        reportProgress(msg);
      }
      return;
    }

    // 2. TimeEdit roosterportaal (https://cloud.timeedit.net/...):
    if (host.endsWith('timeedit.net')) {
      const icalInput = findVisibleIcalInput();

      if (!icalInput) {
        // Stap A: Op de roosterpagina (bv. ri1Q4.html) -> klik exact op <a class="iCalDialog" href="#iCalDialogContent">
        const clickedSubscribe = tryAutoClickBest({
          directSelector: 'a.iCalDialog, a[href="#iCalDialogContent"]',
          textRegex: /^(?:17\s*)?(abonneren|subscribe)$/i,
          maxTextLen: 24,
          actionKey: 'te_subscribe',
        });
        if (clickedSubscribe) {
          const msg = 'Abonneren openen in TimeEdit...';
          showGuideBar(msg, 'working');
          reportProgress(msg);
          setTimeout(scheduleScan, 500);
          return;
        }

        // Stap B: Als we op het TimeEdit-portaalmenu zitten -> open de link onder "Persoonlijk rooster"
        const leftCols = document.querySelectorAll('.leftlistcolumn');
        for (const col of leftCols) {
          const titleText = (col.querySelector('.leftlistTitle')?.textContent || '').trim();
          if (/persoonlijk\s*rooster|personal\s*schedule/i.test(titleText)) {
            const link = col.querySelector('a[href]');
            if (link && link.href) {
              const prev = autoActionState.get('te_personal_schedule') || { count: 0, lastAt: 0 };
              if (prev.count < 2 && Date.now() - prev.lastAt >= 1500) {
                autoActionState.set('te_personal_schedule', {
                  count: prev.count + 1,
                  lastAt: Date.now(),
                });
                const msg = 'Persoonlijk rooster openen in TimeEdit...';
                showGuideBar(msg, 'working');
                reportProgress(msg);
                window.location.href = link.href;
                return;
              }
            }
          }
        }

        const clickedPersonalFallback = tryAutoClickBest({
          directSelector: 'a[href*="/ugent/web/student/ri1Q4.html"], a[href*="myschedule" i]',
          actionKey: 'te_personal_fallback',
        });
        if (clickedPersonalFallback) {
          const msg = 'Persoonlijk rooster openen in TimeEdit...';
          showGuideBar(msg, 'working');
          reportProgress(msg);
          setTimeout(scheduleScan, 800);
          return;
        }

        showGuideBar(
          'Klik op je persoonlijk rooster — daarna gebeurt alles automatisch.',
          'info'
        );
        return;
      }

      // Stap C: Abonneren-venster is zichtbaar -> schakel verplicht naar "Huidige week +12 maanden"
      const timeSel = findSubscribeTimeSelect();
      if (timeSel) {
        if (!timeSel.selectEl.dataset.uforaPlusBound) {
          timeSel.selectEl.dataset.uforaPlusBound = '1';
          timeSel.selectEl.addEventListener('change', () => setTimeout(scan, 400));
        }

        if (timeSel.selectEl.value !== timeSel.targetOption.value) {
          autoConnecting = true;
          const msg = 'Volledig jaar selecteren...';
          showGuideBar(msg, 'working');
          reportProgress(msg);
          const switched = await ensureFullYearTimeRange();
          autoConnecting = false;
          if (!switched) {
            const fallbackMsg =
              'Kies bij "Tijd" voor "Huidige week +12 maanden" — daarna sluit dit tabblad vanzelf.';
            showGuideBar(fallbackMsg, 'info');
            reportProgress(fallbackMsg, true);
            return;
          }
        }
      }

      const freshInput = findVisibleIcalInput();
      const rawUrl = freshInput ? freshInput.value.trim() : '';
      const urlMatch = rawUrl.match(ICS_URL_REGEX) || rawUrl.match(WEBCAL_URL_REGEX);
      const finalUrl = urlMatch ? normalizeCandidate(urlMatch[0]) : null;
      if (!finalUrl || triedAutoUrls.has(finalUrl)) return;

      triedAutoUrls.add(finalUrl);
      autoConnecting = true;
      const saveMsg = 'Rooster opslaan...';
      showGuideBar(saveMsg, 'working');
      reportProgress(saveMsg);

      try {
        if (!chrome?.runtime?.id) return;
        chrome.runtime.sendMessage(
          { type: 'SAVE_ICAL_URL', url: finalUrl, fromAutoConnect: true },
          (response) => {
            autoConnecting = false;
            if (!chrome.runtime.lastError && response && response.ok) {
              autoConnectDone = true;
              currentSavedUrl = response.finalUrl;
              removeBanner();
              showGuideBar(
                'Klaar! Je rooster is gekoppeld. Dit tabblad sluit vanzelf...',
                'success'
              );
              return;
            }
            showGuideBar(
              'Koppelen mislukt. Probeer opnieuw of kopieer de link handmatig.',
              'info'
            );
            reportProgress('Koppelen mislukt — probeer opnieuw.', true);
          }
        );
      } catch {
        autoConnecting = false;
      }
      return;
    }

    // Niet-TimeEdit domeinen (indien actief)
    const found = findIcalUrlOnPage(true);
    if (found && found.url && !triedAutoUrls.has(found.url)) {
      triedAutoUrls.add(found.url);
      autoConnecting = true;
      try {
        if (!chrome?.runtime?.id) return;
        chrome.runtime.sendMessage(
          { type: 'SAVE_ICAL_URL', url: found.url, fromAutoConnect: true },
          (response) => {
            autoConnecting = false;
            if (!chrome.runtime.lastError && response && response.ok) {
              autoConnectDone = true;
              currentSavedUrl = response.finalUrl;
              removeBanner();
              showGuideBar(
                `Gelukt! ${response.eventCount} lessen gekoppeld. Dit venster sluit automatisch...`,
                'success'
              );
            }
          }
        );
      } catch {
        autoConnecting = false;
      }
    }
  }

  /* ==========================================================================
     Passieve 1-klik banner (tijdens normaal browsen op TimeEdit / Oasis)
     ========================================================================== */

  function removeBanner() {
    if (bannerHost && bannerHost.parentNode) {
      bannerHost.parentNode.removeChild(bannerHost);
    }
    bannerHost = null;
  }

  function showBanner(detectedUrl, confidence) {
    if (isAutoConnect) return; // In koppelvenster gebeurt het volledig automatisch
    if (!detectedUrl) return;
    if (detectedUrl === currentSavedUrl || detectedUrl === dismissedUrl) return;
    if (activeDetectedUrl === detectedUrl && bannerHost) return;

    activeDetectedUrl = detectedUrl;
    removeBanner();

    bannerHost = document.createElement('div');
    bannerHost.id = 'ufora-plus-timeedit-banner';
    bannerHost.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;';
    const shadow = bannerHost.attachShadow({ mode: 'closed' });

    const subtitle =
      confidence === 'high'
        ? 'Koppel deze kalenderlink met 1 klik aan je Ufora-agenda.'
        : 'Rooster gedetecteerd. Probeer met 1 klik te koppelen aan Ufora.';

    shadow.innerHTML = `
      <style>
        .card {
          width: 320px;
          max-width: calc(100vw - 32px);
          background: #ffffff;
          color: #0f172a;
          border: 1px solid #dbe4f0;
          border-radius: 14px;
          padding: 14px 16px;
          box-shadow: 0 14px 36px rgba(15, 23, 42, 0.18);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          box-sizing: border-box;
        }
        .header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 6px;
        }
        .badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 13px;
          font-weight: 700;
          color: #1e64c8;
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #16a34a;
        }
        .close {
          border: none;
          background: transparent;
          color: #64748b;
          font-size: 18px;
          line-height: 1;
          cursor: pointer;
          padding: 0 2px;
        }
        .close:hover { color: #0f172a; }
        .desc {
          margin: 0 0 12px;
          font-size: 12.5px;
          line-height: 1.45;
          color: #475569;
        }
        .status {
          margin: 0 0 10px;
          font-size: 12px;
          line-height: 1.4;
          display: none;
        }
        .status.error {
          display: block;
          color: #b91c1c;
          background: #fef2f2;
          border-radius: 8px;
          padding: 8px 10px;
        }
        .status.success {
          display: block;
          color: #15803d;
          background: #f0fdf4;
          border-radius: 8px;
          padding: 8px 10px;
        }
        .actions { display: flex; gap: 8px; }
        .btn-primary {
          flex: 1;
          border: none;
          border-radius: 9px;
          background: #1e64c8;
          color: #ffffff;
          font-size: 13px;
          font-weight: 600;
          padding: 9px 12px;
          cursor: pointer;
          transition: background 0.15s ease;
        }
        .btn-primary:hover { background: #164fa1; }
        .btn-primary:disabled { opacity: 0.65; cursor: default; }
      </style>
      <div class="card">
        <div class="header">
          <div class="badge"><span class="dot"></span>Ufora+ Lessenrooster</div>
          <button class="close" type="button" title="Sluiten">×</button>
        </div>
        <p class="desc">${subtitle}</p>
        <p class="status"></p>
        <div class="actions">
          <button class="btn-primary" type="button">Koppel aan Ufora</button>
        </div>
      </div>
    `;

    const closeBtn = shadow.querySelector('.close');
    const actionBtn = shadow.querySelector('.btn-primary');
    const statusEl = shadow.querySelector('.status');
    const descEl = shadow.querySelector('.desc');

    closeBtn.addEventListener('click', () => {
      dismissedUrl = detectedUrl;
      removeBanner();
    });

    actionBtn.addEventListener('click', async () => {
      if (actionBtn.dataset.done === '1') {
        chrome.runtime.sendMessage({ type: 'OPEN_SCHEDULE' });
        return;
      }

      actionBtn.disabled = true;
      actionBtn.textContent = 'Rooster (12 mnd) ophalen...';
      statusEl.className = 'status';
      statusEl.textContent = '';

      // Als het TimeEdit Abonneren-venster open staat op "Relatief 4 weken",
      // schakel eerst automatisch over naar "Huidige week +12 maanden"
      let urlToSave = detectedUrl;
      if (/timeedit\.net$/i.test(window.location.hostname) && findSubscribeTimeSelect()) {
        await ensureFullYearTimeRange();
        const refreshed = findIcalUrlOnPage();
        if (refreshed && refreshed.url) {
          urlToSave = refreshed.url;
        }
      }

      chrome.runtime.sendMessage(
        { type: 'SAVE_ICAL_URL', url: urlToSave },
        (response) => {
          actionBtn.disabled = false;
          if (chrome.runtime.lastError) {
            statusEl.className = 'status error';
            statusEl.textContent = 'Kon geen verbinding maken met de extensie. Herlaad de pagina en probeer opnieuw.';
            actionBtn.textContent = 'Opnieuw proberen';
            return;
          }

          if (response && response.ok) {
            currentSavedUrl = response.finalUrl;
            descEl.style.display = 'none';
            statusEl.className = 'status success';
            statusEl.textContent = `Gekoppeld! ${response.eventCount} lessen gevonden. Klik voortaan gewoon op Agenda in Ufora.`;
            actionBtn.textContent = 'Open Lessenrooster';
            actionBtn.dataset.done = '1';
          } else {
            statusEl.className = 'status error';
            statusEl.textContent =
              confidence === 'medium'
                ? 'Klik eerst op "Abonneren" om je iCal-link zichtbaar te maken, dan pikken we die automatisch op.'
                : response?.error || 'Koppelen mislukt. Kopieer de iCal-link en plak ze in Ufora+ Agenda.';
            actionBtn.textContent = 'Opnieuw proberen';
          }
        }
      );
    });

    (document.body || document.documentElement).appendChild(bannerHost);
  }

  function scan() {
    if (isAutoConnect) {
      attemptAutoConnect();
      return;
    }
    const found = findIcalUrlOnPage();
    if (found && found.url) {
      showBanner(found.url, found.confidence);
    }
  }

  function scheduleScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 350);
  }

  // Controleer eerst of dit tabblad het begeleide koppelvenster is
  chrome.runtime.sendMessage({ type: 'CHECK_AUTO_CONNECT_TAB' }, (res) => {
    if (!chrome.runtime.lastError && res?.isAutoConnect) {
      isAutoConnect = true;
    }

    chrome.storage.local.get(['icalUrl'], (data) => {
      currentSavedUrl = data?.icalUrl || null;
      scan();

      const observer = new MutationObserver(scheduleScan);
      if (document.body) {
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['value', 'href'],
        });
      }
    });
  });
})();
