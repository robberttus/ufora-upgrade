(() => {
  'use strict';

  const HOME_NAV_ATTR = 'data-ufora-plus-home-nav';
  const HOME_ACTIVE_ATTR = 'data-ufora-plus-home-active';
  const HOME_HIDDEN_ORIG_ATTR = 'data-ufora-plus-home-hidden-orig';
  const ANDER_MENU_ID = 'ufora-plus-home-ander-menu';
  const BLUE_FOOTER_ID = 'ufora-plus-blue-footer';
  const STYLE_HOME_ID = 'ufora-plus-home-style';
  const STYLE_DROPDOWNS_ID = 'ufora-plus-home-dropdowns-style';
  const STYLE_FOOTER_ID = 'ufora-plus-home-footer-style';
  const SESSION_TAB_KEY = 'ufora_plus_home_active_tab';
  const DEFAULT_HOME_PINNED = ['Vakken', 'Aankondigingen', 'Agenda'];

  let settings = {
    homeSplitTabs: true,
    homeDefaultTab: 'courses',
    homeFixFooter: true,
    highlightActiveNav: true,
  };

  let pinnedHomeTools = [...DEFAULT_HOME_PINNED];
  let cachedDiscovered = { uforaTools: [], otherTools: [], homeTools: [], courseTools: [] };
  let activeTab = null;
  let syncTimer = null;

  try {
    const saved = sessionStorage.getItem(SESSION_TAB_KEY);
    if (saved === 'courses' || saved === 'announcements') {
      activeTab = saved;
    }
  } catch {
    // Negeer
  }

  function getActiveTab() {
    if (activeTab === 'courses' || activeTab === 'announcements') return activeTab;
    return settings.homeDefaultTab === 'announcements' ? 'announcements' : 'courses';
  }

  function isMainHomepage() {
    const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
    return path === '/d2l/home' || path === '/d2l/home/6606';
  }

  function queryAllDeep(root, selector, results = []) {
    if (!root) return results;
    try {
      const matched = root.querySelectorAll(selector);
      for (const el of matched) results.push(el);
    } catch {
      // Negeer
    }
    const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
    for (const el of all) {
      if (el.shadowRoot) {
        queryAllDeep(el.shadowRoot, selector, results);
      }
    }
    return results;
  }

  /**
   * Loopt omhoog door zowel normale DOM als ShadowRoot-grenzen heen!
   */
  function closestDeep(el, selector) {
    let cur = el;
    while (cur) {
      if (cur.nodeType === 1 && cur.matches?.(selector)) return cur;
      cur =
        cur.parentElement ||
        (cur.getRootNode?.() instanceof ShadowRoot ? cur.getRootNode().host : null);
    }
    return null;
  }

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getWidgetHeadingText(widget) {
    const heading =
      widget.querySelector('.d2l-widget-header h2') ||
      widget.querySelector('.d2l-widget-header .d2l-heading') ||
      widget.querySelector('.d2l-widget-header a') ||
      widget.querySelector('.d2l-widget-header') ||
      widget.querySelector('h2');
    return (heading?.textContent || '').replace(/\s+/g, ' ').trim();
  }

  const FALLBACK_QUICK_LINKS = [
    { text: 'Wegwijs voor studenten', href: 'https://www.ugent.be/student/nl', target: '_blank' },
    { text: 'Onderwijstools en lesopnames', href: 'https://www.ugent.be/student/nl/administratie/ufora', target: '_blank' },
    { text: 'Ufora info', href: 'https://www.ugent.be/student/nl/administratie/ufora', target: '_blank' },
    { text: 'Inschrijven in cursus', href: '/d2l/le/discovery/view/home', target: '' },
    { text: 'Uitschrijven uit cursus', href: '/d2l/le/discovery/view/home', target: '' },
    { text: 'Archief Ufora-aankondigingen', href: '/d2l/lms/news/main.d2l?ou=6606', target: '' },
  ];

  function getDeepTextAndAnchors(root) {
    let text = (root?.textContent || '').trim();
    const anchors = queryAllDeep(root, 'a[href]');

    const iframes = queryAllDeep(root, 'iframe');
    for (const ifr of iframes) {
      if (!ifr.dataset.uforaPlusLoadBound) {
        ifr.dataset.uforaPlusLoadBound = '1';
        ifr.addEventListener('load', () => scheduleApply());
      }
      try {
        const doc = ifr.contentDocument;
        if (!doc?.body) continue;
        text += ' ' + (doc.body.textContent || '');
        const ifrAnchors = queryAllDeep(doc.body, 'a[href]');
        for (const a of ifrAnchors) anchors.push(a);
      } catch {
        // Cross-origin of sandboxed iframe
      }
    }
    return { text: text.toLowerCase(), anchors };
  }

  function findHomepageWidgets() {
    const homepage =
      document.querySelector('.d2l-homepage') ||
      document.querySelector('.d2l-page-main') ||
      document.body;
    if (!homepage) {
      return {
        homepage: null,
        coursesWidget: null,
        announcementsWidget: null,
        linksWidget: null,
        linksAnchors: [],
        footerBlocks: [],
      };
    }

    const widgets = Array.from(homepage.querySelectorAll('.d2l-widget'));
    let coursesWidget = null;
    let announcementsWidget = null;
    let linksWidget = null;
    let linksAnchors = [];
    const footerBlocks = [];

    for (const w of widgets) {
      const title = getWidgetHeadingText(w).toLowerCase();
      const { text: textSample, anchors } = getDeepTextAndAnchors(w);

      if (
        !coursesWidget &&
        (w.querySelector('d2l-my-courses, d2l-my-courses-container, d2l-enrollments, [class*="my-courses"]') ||
          /\b(mijn\s+cursussen|mijn\s+vakken|cursussen|vakken|my\s+courses|courses|opleidingsonderdelen)\b/i.test(
            title
          ))
      ) {
        coursesWidget = w;
        continue;
      }

      if (
        !announcementsWidget &&
        (w.querySelector('a[href*="/d2l/lms/news/"], .d2l-news-list, [id*="news"]') ||
          /\b(aankondigingen|announcements|nieuws|mededelingen)\b/i.test(title))
      ) {
        announcementsWidget = w;
        continue;
      }

      if (
        !linksWidget &&
        (/wegwijs\s+voor\s+studenten/i.test(textSample) ||
          /onderwijstools\s+en\s+lesopnames/i.test(textSample) ||
          (/inschrijven\s+in\s+cursus/i.test(textSample) &&
            /uitschrijven\s+uit\s+cursus/i.test(textSample)) ||
          /archief\s+ufora-aankondigingen/i.test(textSample))
      ) {
        linksWidget = w;
        linksAnchors = anchors;
        continue;
      }

      const hasFooterText =
        /ufora\s*helpdesk/i.test(textSample) ||
        (/privacyverklaring/i.test(textSample) && /universiteit\s+gent/i.test(textSample)) ||
        /©\s*\d{4}\s*universiteit\s+gent/i.test(textSample);

      const hasFooterIframe = Boolean(
        w.querySelector('iframe[src*="footer" i], iframe[title*="footer" i]') ||
          (!title &&
            w.querySelector('iframe') &&
            w.getBoundingClientRect().height > 0 &&
            w.getBoundingClientRect().height <= 180)
      );

      if (hasFooterText || hasFooterIframe) {
        footerBlocks.push(w);
      }
    }

    // Diepe fallback via closestDeep (werkt ook dwars door Shadow DOM heen!)
    if (!linksWidget) {
      const allAnchors = queryAllDeep(homepage, 'a[href]');
      const wegwijsAnchor = allAnchors.find((a) =>
        /wegwijs\s+voor\s+studenten|onderwijstools\s+en\s+lesopnames|archief\s+ufora-aankondigingen/i.test(
          (a.textContent || '').trim()
        )
      );
      if (wegwijsAnchor) {
        const card =
          closestDeep(wegwijsAnchor, '.d2l-widget, .d2l-tile, .d2l-box, section, aside') ||
          closestDeep(wegwijsAnchor, 'ul, d2l-list')?.parentElement;
        if (card && card !== homepage && card !== coursesWidget && card !== announcementsWidget) {
          linksWidget = card;
          linksAnchors = getDeepTextAndAnchors(card).anchors;
        }
      }
    }

    // Structurele fallback: als de Wegwijs-kaart een sandboxed/trage iframe is in de rechterkolom onder Aankondigingen
    if (!linksWidget && announcementsWidget) {
      const annCol = findColumnWrapper(announcementsWidget, homepage);
      if (annCol) {
        const colWidgets = Array.from(annCol.querySelectorAll('.d2l-widget'));
        for (const cw of colWidgets) {
          if (cw === announcementsWidget || cw === coursesWidget || footerBlocks.includes(cw)) continue;
          linksWidget = cw;
          linksAnchors = getDeepTextAndAnchors(cw).anchors;
          break;
        }
      }
    }

    // Extra fallback: enige overige hoofdwigdet zonder koptekst (typisch de Wegwijs-zijbalk)
    if (!linksWidget && coursesWidget && announcementsWidget) {
      for (const w of widgets) {
        if (w === coursesWidget || w === announcementsWidget || footerBlocks.includes(w)) continue;
        const heading = getWidgetHeadingText(w);
        if (!heading) {
          linksWidget = w;
          linksAnchors = getDeepTextAndAnchors(w).anchors;
          break;
        }
      }
    }

    const extraFooters = document.querySelectorAll(
      'body > footer, .d2l-page-footer, .d2l-footer, .d2l-homepage-footer, .d2l-powered-by, [class*="powered-by"], [class*="d2l-footer"]'
    );
    for (const el of extraFooters) {
      if (el.id === BLUE_FOOTER_ID) continue;
      if (!footerBlocks.includes(el)) footerBlocks.push(el);
    }

    for (const child of Array.from(document.body.children)) {
      if (child.id === BLUE_FOOTER_ID || child.id === ANDER_MENU_ID) continue;
      if (child.tagName === 'HEADER' || child.tagName === 'SCRIPT' || child.tagName === 'STYLE') continue;
      const txt = (child.textContent || '').trim();
      if (txt.length > 0 && txt.length < 140 && /mogelijk\s+gemaakt\s+door|powered\s+by/i.test(txt)) {
        if (!footerBlocks.includes(child)) footerBlocks.push(child);
      }
    }

    return { homepage, coursesWidget, announcementsWidget, linksWidget, linksAnchors, footerBlocks };
  }

  /* ==========================================================================
     Stijlen voor homepagina-header, widget-uitklapmenu's & splitsing
     ========================================================================== */

  function ensureHomeStyles() {
    if (!document.getElementById(STYLE_HOME_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_HOME_ID;
      style.textContent = `
        header .d2l-navigation-s-main-wrapper,
        header .d2l-navigation-s-main,
        header [data-ufora-plus-nav-container="1"] {
          opacity: 1 !important;
          visibility: visible !important;
          transition: none !important;
        }

        .up-nav-item {
          display: inline-flex !important;
          align-items: center !important;
          visibility: visible !important;
          opacity: 1 !important;
          margin-right: 24px !important;
          flex-shrink: 0 !important;
        }

        .up-nav-link {
          color: #ffffff !important;
          text-decoration: none !important;
          font-family: inherit !important;
          font-size: 0.95rem !important;
          font-weight: 400 !important;
          line-height: 1.4 !important;
          padding: 4px 0 !important;
          white-space: nowrap !important;
          cursor: pointer !important;
        }

        .up-nav-link:hover {
          color: #ffffff !important;
          text-decoration: underline !important;
          text-underline-offset: 6px !important;
        }

        [${HOME_ACTIVE_ATTR}="1"] {
          color: #ffffff !important;
          text-decoration: underline !important;
          text-underline-offset: 6px !important;
          text-decoration-thickness: 2px !important;
          font-weight: 600 !important;
        }

        [data-ufora-plus-fullcol="1"] {
          width: 100% !important;
          max-width: 100% !important;
          flex: 1 1 100% !important;
          float: none !important;
          padding-left: 0 !important;
          padding-right: 0 !important;
        }

        .up-ander-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          background: transparent;
          border: none;
          color: #ffffff;
          font-family: inherit;
          font-size: 0.95rem;
          font-weight: 400;
          padding: 4px 2px;
          cursor: pointer;
          white-space: nowrap;
        }

        .up-ander-btn:hover {
          text-decoration: underline;
          text-underline-offset: 6px;
        }

        .up-ander-btn svg {
          width: 14px;
          height: 14px;
          transition: transform 0.14s ease;
        }

        .up-ander-btn[aria-expanded="true"] svg {
          transform: rotate(180deg);
        }

        #${ANDER_MENU_ID} {
          position: fixed;
          z-index: 2147483640;
          min-width: 220px;
          max-width: 300px;
          max-height: 70vh;
          overflow-y: auto;
          background: #ffffff;
          border: 1px solid #d8e1ec;
          border-radius: 10px;
          box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16), 0 2px 6px rgba(15, 23, 42, 0.08);
          padding: 6px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          display: none;
        }

        #${ANDER_MENU_ID}.is-open {
          display: block;
        }

        #${ANDER_MENU_ID} a {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 9px 12px;
          border-radius: 7px;
          text-decoration: none;
          color: #1e293b;
          font-size: 13.5px;
          line-height: 1.35;
        }

        #${ANDER_MENU_ID} a:hover {
          background: #f1f5f9;
          color: #1e64c8;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    if (!document.getElementById(STYLE_DROPDOWNS_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_DROPDOWNS_ID;
      style.textContent = `
        .d2l-homepage .d2l-widget-header d2l-dropdown,
        .d2l-homepage .d2l-widget-header d2l-dropdown-context-menu,
        .d2l-homepage .d2l-widget-header d2l-dropdown-more,
        .d2l-homepage .d2l-widget-header .d2l-homepage-header-menu-wrapper,
        .d2l-homepage .d2l-widget-header .d2l-widget-header-action,
        .d2l-homepage .d2l-widget-header d2l-button-icon,
        .d2l-homepage .d2l-widget-header d2l-icon[icon*="chevron"] {
          display: none !important;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }
  }

  /* ==========================================================================
     1. Blauwe homepagina-header: enkel vastgemaakte items + één "Ander ▾" menu
     ========================================================================== */

  function findHomeNavContainer() {
    const header = document.querySelector('header') || document.body;
    if (!header) return null;

    const agendaLinks = queryAllDeep(header, 'a[href*="/d2l/le/calendar"]');
    for (const a of agendaLinks) {
      const item = a.closest('.d2l-navigation-s-item') || a.parentElement;
      if (item && item.parentElement && isElementVisible(item.parentElement)) {
        return item.parentElement;
      }
    }

    const allItems = queryAllDeep(header, '.d2l-navigation-s-item');
    for (const item of allItems) {
      if (item.getAttribute(HOME_NAV_ATTR) === '1') continue;
      if (item.parentElement && isElementVisible(item.parentElement)) {
        return item.parentElement;
      }
    }

    return null;
  }

  function extractOriginalHomeNavItems(navContainer) {
    const items = [];
    const seen = new Set();
    let templateItem = null;

    const origChildren = Array.from(navContainer.children).filter(
      (c) => c.getAttribute(HOME_NAV_ATTR) !== '1' && c.classList?.contains('d2l-navigation-s-item')
    );

    const addItem = (text, href, target = '') => {
      const clean = (text || '').replace(/\s+/g, ' ').trim();
      if (!clean || !href || href.startsWith('#') || href.startsWith('javascript:')) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ text: clean, href, target });
    };

    for (const child of origChildren) {
      const d2lMenuLinks = queryAllDeep(child, 'd2l-menu-item-link');
      const hasDropdown =
        d2lMenuLinks.length > 0 ||
        Boolean(child.querySelector('d2l-dropdown, d2l-menu, .d2l-navigation-s-group-text'));

      if (hasDropdown) {
        for (const el of d2lMenuLinks) {
          addItem(el.getAttribute('text') || el.textContent, el.getAttribute('href'), el.getAttribute('target') || '');
        }
        const anchors = queryAllDeep(
          child,
          'd2l-dropdown-content a[href], d2l-menu a[href], .d2l-navigation-s-group-wrapper a[href]'
        );
        for (const a of anchors) {
          addItem(a.textContent, a.getAttribute('href'), a.getAttribute('target') || '');
        }
      } else {
        const a = child.querySelector('a.d2l-navigation-s-link, a[href]');
        if (a) {
          if (!templateItem) templateItem = child;
          addItem(a.textContent, a.getAttribute('href'), a.getAttribute('target') || '');
        }
      }
    }

    return { origChildren, items, templateItem };
  }

  function persistDiscoveredHomeTools(names) {
    const prev = Array.isArray(cachedDiscovered.homeTools) ? cachedDiscovered.homeTools : [];
    const seen = new Set(prev.map((x) => x.toLowerCase()));
    const next = [...prev];
    for (const name of names) {
      const clean = (name || '').trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      next.push(clean);
    }
    if (next.length !== prev.length) {
      cachedDiscovered = { ...cachedDiscovered, homeTools: next };
      try {
        if (chrome?.runtime?.id) {
          chrome.storage.local.set({ discoveredTools: cachedDiscovered });
        }
      } catch {
        // Negeer
      }
    }
  }

  function buildNavLinkItem(item) {
    const wrapper = document.createElement('div');
    wrapper.className = 'up-nav-item';
    wrapper.setAttribute(HOME_NAV_ATTR, '1');
    wrapper.style.cssText =
      'display:inline-flex!important;align-items:center!important;visibility:visible!important;opacity:1!important;margin-right:24px!important;flex-shrink:0!important;';

    const link = document.createElement('a');
    link.className = 'up-nav-link';
    link.href = item.href || '#';
    link.textContent = item.text;
    link.title = item.text;
    link.style.cssText =
      'color:#ffffff!important;text-decoration:none;font-size:0.95rem!important;font-weight:400;line-height:1.4!important;padding:4px 0!important;white-space:nowrap!important;cursor:pointer!important;';
    if (item.target) {
      link.target = item.target;
      if (item.target === '_blank') link.rel = 'noopener noreferrer';
    }
    if (item.onClick) {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        item.onClick();
      });
    }
    if (item.isActive && settings.highlightActiveNav) {
      link.setAttribute(HOME_ACTIVE_ATTR, '1');
    }
    wrapper.appendChild(link);
    return wrapper;
  }

  function closeAnderMenu() {
    const menu = document.getElementById(ANDER_MENU_ID);
    if (menu) menu.classList.remove('is-open');
    document.querySelectorAll('.up-ander-btn[aria-expanded="true"]').forEach((b) => {
      b.setAttribute('aria-expanded', 'false');
    });
  }

  function buildAnderDropdownItem(remainingItems) {
    const wrapper = document.createElement('div');
    wrapper.className = 'up-nav-item';
    wrapper.setAttribute(HOME_NAV_ATTR, '1');
    wrapper.style.cssText =
      'display:inline-flex!important;align-items:center!important;visibility:visible!important;opacity:1!important;margin-right:24px!important;flex-shrink:0!important;';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'up-ander-btn';
    btn.style.cssText =
      'display:inline-flex!important;align-items:center!important;gap:5px!important;background:transparent!important;border:none!important;color:#ffffff!important;font-family:inherit!important;font-size:0.95rem!important;font-weight:400;padding:4px 0!important;cursor:pointer!important;white-space:nowrap!important;';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML =
      '<span>Ander</span><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5.5 7.5L10 12L14.5 7.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      let menu = document.getElementById(ANDER_MENU_ID);
      const isAlreadyOpen = menu && menu.classList.contains('is-open');
      closeAnderMenu();
      if (isAlreadyOpen) return;

      if (!menu) {
        menu = document.createElement('div');
        menu.id = ANDER_MENU_ID;
        menu.setAttribute('role', 'menu');
        document.body.appendChild(menu);
      }

      menu.textContent = '';
      for (const it of remainingItems) {
        const a = document.createElement('a');
        a.href = it.href || '#';
        a.textContent = it.text;
        a.setAttribute('role', 'menuitem');
        if (it.target) {
          a.target = it.target;
          if (it.target === '_blank') a.rel = 'noopener noreferrer';
        }
        if (it.onClick) {
          a.addEventListener('click', (ev) => {
            ev.preventDefault();
            closeAnderMenu();
            it.onClick();
          });
        }
        menu.appendChild(a);
      }

      const r = btn.getBoundingClientRect();
      const left = Math.max(12, Math.min(r.left, window.innerWidth - 240));
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(r.bottom + 8)}px`;
      menu.classList.add('is-open');
      btn.setAttribute('aria-expanded', 'true');
    });

    wrapper.appendChild(btn);
    return wrapper;
  }

  document.addEventListener('click', (e) => {
    const menu = document.getElementById(ANDER_MENU_ID);
    if (!menu || !menu.classList.contains('is-open')) return;
    if (menu.contains(e.target)) return;
    if (e.target?.closest?.('.up-ander-btn')) return;
    closeAnderMenu();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAnderMenu();
  });

  function applyHomeHeader(homepage, coursesWidget, announcementsWidget) {
    ensureHomeStyles();
    closeAnderMenu();

    const navContainer = findHomeNavContainer();
    if (!navContainer) return;

    // Voorkom dat Brightspace's eigen overflow-script een parent op opacity: 0 (vervagen) zet
    let anc = navContainer;
    while (anc && anc !== document.body) {
      anc.setAttribute('data-ufora-plus-nav-container', '1');
      anc.style.setProperty('opacity', '1', 'important');
      anc.style.setProperty('visibility', 'visible', 'important');
      anc.style.setProperty('transition', 'none', 'important');
      if (anc.tagName === 'HEADER') break;
      anc = anc.parentElement || (anc.getRootNode?.() instanceof ShadowRoot ? anc.getRootNode().host : null);
    }

    // Verwijder vorige geïnjecteerde items en herstel originele voor een schone opbouw
    navContainer.querySelectorAll(`[${HOME_NAV_ATTR}="1"]`).forEach((el) => el.remove());
    navContainer.querySelectorAll(`[${HOME_HIDDEN_ORIG_ATTR}="1"]`).forEach((el) => {
      el.style.removeProperty('display');
      el.removeAttribute(HOME_HIDDEN_ORIG_ATTR);
    });

    const { origChildren, items: origItems, templateItem } = extractOriginalHomeNavItems(navContainer);

    const allItems = [];
    const canSplit = Boolean(settings.homeSplitTabs && coursesWidget && announcementsWidget);
    const curTab = getActiveTab();

    if (canSplit) {
      allItems.push({
        text: 'Vakken',
        href: '#vakken',
        isActive: curTab === 'courses',
        onClick: () => {
          activeTab = 'courses';
          try { sessionStorage.setItem(SESSION_TAB_KEY, activeTab); } catch {}
          applyAll();
        },
      });
      allItems.push({
        text: 'Aankondigingen',
        href: '#aankondigingen',
        isActive: curTab === 'announcements',
        onClick: () => {
          activeTab = 'announcements';
          try { sessionStorage.setItem(SESSION_TAB_KEY, activeTab); } catch {}
          applyAll();
        },
      });
    }

    for (const it of origItems) {
      if (allItems.some((x) => x.text.toLowerCase() === it.text.toLowerCase())) continue;
      allItems.push(it);
    }

    if (allItems.length === 0) return; // Veiligheid: verberg nooit alles als er geen items gevonden zijn

    persistDiscoveredHomeTools(origItems.map((i) => i.text));

    // Verberg alle originele items (incl. Brightspace's eigen .d2l-navigation-s-more)
    const insertAnchor = origChildren[0] || navContainer.firstChild;
    for (const ch of origChildren) {
      ch.style.setProperty('display', 'none', 'important');
      ch.setAttribute(HOME_HIDDEN_ORIG_ATTR, '1');
    }
    navContainer.querySelectorAll('.d2l-navigation-s-more').forEach((m) => {
      m.style.setProperty('display', 'none', 'important');
      m.setAttribute(HOME_HIDDEN_ORIG_ATTR, '1');
    });

    const pinnedSet = new Set(
      (Array.isArray(pinnedHomeTools) ? pinnedHomeTools : DEFAULT_HOME_PINNED)
        .map((x) => String(x || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const wantedPinned = allItems.filter((it) => pinnedSet.has(it.text.toLowerCase()));
    const headerEl = document.querySelector('header') || document.body;
    const blueBar =
      navContainer.closest('d2l-navigation-main-footer, .d2l-navigation-s-main-wrapper, header') ||
      headerEl;
    const barRect = blueBar.getBoundingClientRect();
    const maxRight =
      Math.min(
        barRect.width > 200 ? barRect.right : document.documentElement.clientWidth,
        document.documentElement.clientWidth
      ) - 24;

    const isOverflowing = () => {
      for (const ch of Array.from(navContainer.children)) {
        if (window.getComputedStyle(ch).display === 'none') continue;
        const r = ch.getBoundingClientRect();
        if (r.width > 0 && r.right > maxRight) return true;
      }
      return false;
    };

    const actuallyPinnedKeys = new Set();
    const pinnedNodes = [];

    for (const item of wantedPinned) {
      const node = buildNavLinkItem(item);
      navContainer.insertBefore(node, insertAnchor);
      const key = item.text.toLowerCase();
      actuallyPinnedKeys.add(key);
      pinnedNodes.push({ key, node });

      if (isOverflowing()) {
        node.remove();
        actuallyPinnedKeys.delete(key);
        pinnedNodes.pop();
        break;
      }
    }

    let remaining = allItems.filter((it) => !actuallyPinnedKeys.has(it.text.toLowerCase()));
    if (remaining.length > 0) {
      let anderEl = buildAnderDropdownItem(remaining);
      navContainer.insertBefore(anderEl, insertAnchor);

      while (pinnedNodes.length > 0 && isOverflowing()) {
        const last = pinnedNodes.pop();
        last.node.remove();
        actuallyPinnedKeys.delete(last.key);
      }

      const finalRemaining = allItems.filter((it) => !actuallyPinnedKeys.has(it.text.toLowerCase()));
      if (finalRemaining.length !== remaining.length) {
        anderEl.remove();
        navContainer.insertBefore(buildAnderDropdownItem(finalRemaining), insertAnchor);
      }
    }
  }

  /* ==========================================================================
     2. Vakken & Aankondigingen splitsen op de homepagina
     ========================================================================== */

  function findColumnWrapper(widget, homepage) {
    let cur = widget.parentElement;
    while (cur && cur !== homepage && cur !== document.body) {
      if (
        /\bhomepage-col-/i.test(cur.className || '') ||
        /\bd2l-homepage-col/i.test(cur.className || '')
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function hasOtherVisibleWidgets(col, excludedWidget) {
    if (!col) return true;
    const widgets = col.querySelectorAll('.d2l-widget');
    for (const w of widgets) {
      if (w === excludedWidget) continue;
      if (w.getAttribute('data-ufora-plus-tab-hidden') === '1') continue;
      if (w.getAttribute('data-ufora-plus-footer-hidden') === '1') continue;
      if (window.getComputedStyle(w).display !== 'none') return true;
    }
    return false;
  }

  function clearWidgetSplit() {
    document.querySelectorAll('[data-ufora-plus-tab-hidden="1"]').forEach((el) => {
      el.style.removeProperty('display');
      el.removeAttribute('data-ufora-plus-tab-hidden');
    });
    document.querySelectorAll('[data-ufora-plus-fullcol="1"]').forEach((el) => {
      el.removeAttribute('data-ufora-plus-fullcol');
    });
  }

  function applyWidgetSplit(homepage, coursesWidget, announcementsWidget) {
    if (!settings.homeSplitTabs || !homepage || !coursesWidget || !announcementsWidget) {
      clearWidgetSplit();
      return;
    }

    // Reset eerdere split-aanpassingen
    clearWidgetSplit();

    const currentTab = getActiveTab();
    const showWidget = currentTab === 'courses' ? coursesWidget : announcementsWidget;
    const showCol = findColumnWrapper(showWidget, homepage);
    const showRow = showWidget.closest('.homepage-row');

    // Verberg ALLE andere widgets op de homepagina (incl. de witte Wegwijs-kaart op zowel Vakken als Aankondigingen!)
    const allWidgets = homepage.querySelectorAll('.d2l-widget, .d2l-tile');
    for (const w of allWidgets) {
      if (w === showWidget || w.contains(showWidget) || showWidget.contains(w)) continue;
      w.style.setProperty('display', 'none', 'important');
      w.setAttribute('data-ufora-plus-tab-hidden', '1');
    }

    // Verberg alle andere kolommen die de actieve widget niet bevatten
    const allCols = homepage.querySelectorAll('[class*="homepage-col-"], [class*="d2l-homepage-col"]');
    for (const col of allCols) {
      if (col === showCol || col.contains(showWidget)) continue;
      col.style.setProperty('display', 'none', 'important');
      col.setAttribute('data-ufora-plus-tab-hidden', '1');
    }

    // Verberg alle andere rijen die de actieve widget niet bevatten
    const allRows = homepage.querySelectorAll('.homepage-row');
    for (const row of allRows) {
      if (row === showRow || row.contains(showWidget)) continue;
      row.style.setProperty('display', 'none', 'important');
      row.setAttribute('data-ufora-plus-tab-hidden', '1');
    }

    // Geef de actieve sectie en haar kolom de volledige breedte
    if (showCol) {
      showCol.style.removeProperty('display');
      showCol.setAttribute('data-ufora-plus-fullcol', '1');
    }
    if (showRow) {
      showRow.style.removeProperty('display');
    }
    showWidget.style.removeProperty('display');
  }

  /* ==========================================================================
     3. Volledige blauwe homepagina-footer (+ Wegwijs-links horizontaal)
     ========================================================================== */

  function extractFooterLinks(footerBlocks) {
    const links = {
      privacy: 'https://www.ugent.be/nl/univgent/privacy/privacyverklaring.htm',
      helpdesk: 'https://www.ugent.be/student/nl/administratie/ufora',
      facebook: 'https://www.facebook.com/ugent',
      twitter: 'https://twitter.com/ugent',
      linkedin: 'https://www.linkedin.com/school/ghent-university/',
      youtube: 'https://www.youtube.com/user/UGent',
      instagram: 'https://www.instagram.com/ugent/',
    };

    for (const block of footerBlocks || []) {
      const anchors = queryAllDeep(block, 'a[href]');
      for (const a of anchors) {
        const href = a.getAttribute('href') || '';
        const text = (a.textContent || '').toLowerCase();
        if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;
        if (/privacy/i.test(text) || /privacy/i.test(href)) links.privacy = href;
        else if (/helpdesk|support/i.test(text) || /helpdesk/i.test(href)) links.helpdesk = href;
        else if (/facebook\.com/i.test(href)) links.facebook = href;
        else if (/twitter\.com|x\.com/i.test(href)) links.twitter = href;
        else if (/linkedin\.com/i.test(href)) links.linkedin = href;
        else if (/youtube\.com/i.test(href)) links.youtube = href;
        else if (/instagram\.com/i.test(href)) links.instagram = href;
      }
    }

    return links;
  }

  function extractQuickLinksWidget(linksWidget, preCollectedAnchors = []) {
    if (!linksWidget && preCollectedAnchors.length === 0) return [];
    const out = [];
    const seen = new Set();
    const anchors = preCollectedAnchors.length > 0 ? preCollectedAnchors : queryAllDeep(linksWidget, 'a[href]');
    for (const a of anchors) {
      const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
      const href = a.getAttribute('href') || '';
      const target = a.getAttribute('target') || '';
      if (!text || !href || href.startsWith('#') || href.startsWith('javascript:')) continue;
      if (/^privacyverklaring$/i.test(text)) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ text, href, target });
    }
    return out;
  }

  function applyFooterFix(homepage, linksWidget, linksAnchors, footerBlocks) {
    const existingStyle = document.getElementById(STYLE_FOOTER_ID);
    const existingBlueFooter = document.getElementById(BLUE_FOOTER_ID);
    const shouldMoveQuickLinks = Boolean(settings.homeSplitTabs);

    if (!settings.homeFixFooter && !shouldMoveQuickLinks) {
      if (existingStyle) existingStyle.remove();
      if (existingBlueFooter) existingBlueFooter.remove();
      document.querySelectorAll('[data-ufora-plus-footer-hidden="1"]').forEach((el) => {
        el.style.removeProperty('display');
        el.removeAttribute('data-ufora-plus-footer-hidden');
      });
      return;
    }

    const links = extractFooterLinks(footerBlocks);
    let quickLinks = shouldMoveQuickLinks ? extractQuickLinksWidget(linksWidget, linksAnchors) : [];
    if (shouldMoveQuickLinks && quickLinks.length === 0 && linksWidget) {
      quickLinks = FALLBACK_QUICK_LINKS;
    }

    const blocksToHide = settings.homeFixFooter ? [...(footerBlocks || [])] : [];
    if (shouldMoveQuickLinks && linksWidget) {
      blocksToHide.push(linksWidget);
    }

    for (const block of blocksToHide) {
      block.style.setProperty('display', 'none', 'important');
      block.setAttribute('data-ufora-plus-footer-hidden', '1');

      const col = findColumnWrapper(block, homepage);
      if (col && !hasOtherVisibleWidgets(col, block)) {
        col.style.setProperty('display', 'none', 'important');
        col.setAttribute('data-ufora-plus-footer-hidden', '1');
      }

      const row = block.closest('.homepage-row');
      if (row && !row.querySelector('.d2l-widget:not([data-ufora-plus-footer-hidden="1"])')) {
        row.style.setProperty('display', 'none', 'important');
        row.setAttribute('data-ufora-plus-footer-hidden', '1');
      }
    }

    if (!existingStyle) {
      const style = document.createElement('style');
      style.id = STYLE_FOOTER_ID;
      style.textContent = `
        html { min-height: 100% !important; }
        body {
          min-height: 100vh !important;
          display: flex !important;
          flex-direction: column !important;
          overflow-x: hidden !important;
        }
        .d2l-page-main,
        .d2l-page-main-padding {
          flex: 1 0 auto !important;
          width: 100% !important;
          box-sizing: border-box !important;
        }

        #${BLUE_FOOTER_ID} {
          margin-top: auto !important;
          width: 100% !important;
          box-sizing: border-box !important;
          background: #1e64c8 !important;
          color: #ffffff !important;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
          padding: 22px 32px !important;
          overflow: hidden !important;
        }

        #${BLUE_FOOTER_ID} .up-ft-wrap {
          max-width: 1200px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        #${BLUE_FOOTER_ID} .up-ft-quicklinks {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px 24px;
          padding-bottom: 14px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.22);
          font-size: 13.5px;
        }

        #${BLUE_FOOTER_ID} .up-ft-quicklinks a {
          color: rgba(255, 255, 255, 0.94) !important;
          text-decoration: none !important;
          font-weight: 500;
          white-space: nowrap;
        }

        #${BLUE_FOOTER_ID} .up-ft-quicklinks a:hover {
          color: #ffffff !important;
          text-decoration: underline !important;
        }

        #${BLUE_FOOTER_ID} .up-ft-inner {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 14px 24px;
        }

        #${BLUE_FOOTER_ID} .up-ft-socials {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        #${BLUE_FOOTER_ID} .up-ft-social {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 34px;
          height: 34px;
          border-radius: 6px;
          background: #ffffff;
          color: #1e64c8;
          text-decoration: none;
          transition: transform 0.12s ease, opacity 0.12s ease;
        }

        #${BLUE_FOOTER_ID} .up-ft-social:hover {
          transform: translateY(-1px);
          opacity: 0.92;
        }

        #${BLUE_FOOTER_ID} .up-ft-social svg {
          width: 18px;
          height: 18px;
          fill: currentColor;
        }

        #${BLUE_FOOTER_ID} .up-ft-links {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px 24px;
          font-size: 13.5px;
        }

        #${BLUE_FOOTER_ID} .up-ft-links a {
          color: #ffffff !important;
          text-decoration: none !important;
          font-weight: 500;
        }

        #${BLUE_FOOTER_ID} .up-ft-links a:hover {
          text-decoration: underline !important;
        }

        #${BLUE_FOOTER_ID} .up-ft-copy {
          color: rgba(255, 255, 255, 0.88);
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    const sig = JSON.stringify({ links, quickLinks });
    if (existingBlueFooter && existingBlueFooter.dataset.sig === sig) return;
    if (existingBlueFooter) existingBlueFooter.remove();

    const footer = document.createElement('footer');
    footer.id = BLUE_FOOTER_ID;
    footer.dataset.sig = sig;
    footer.setAttribute('aria-label', 'Universiteit Gent footer');

    const wrap = document.createElement('div');
    wrap.className = 'up-ft-wrap';

    if (quickLinks.length > 0) {
      const qlRow = document.createElement('div');
      qlRow.className = 'up-ft-quicklinks';
      for (const ql of quickLinks) {
        const a = document.createElement('a');
        a.href = ql.href;
        a.textContent = ql.text;
        if (ql.target) {
          a.target = ql.target;
          if (ql.target === '_blank') a.rel = 'noopener noreferrer';
        }
        qlRow.appendChild(a);
      }
      wrap.appendChild(qlRow);
    }

    const bottomRow = document.createElement('div');
    bottomRow.className = 'up-ft-inner';
    bottomRow.innerHTML = `
      <div class="up-ft-socials">
        <a class="up-ft-social" href="${links.facebook}" target="_blank" rel="noopener noreferrer" aria-label="Facebook">
          <svg viewBox="0 0 24 24"><path d="M14 9h3V6h-3c-2.2 0-4 1.8-4 4v2H7v3h3v6h3v-6h3l1-3h-4v-2c0-.6.4-1 1-1z"/></svg>
        </a>
        <a class="up-ft-social" href="${links.twitter}" target="_blank" rel="noopener noreferrer" aria-label="X / Twitter">
          <svg viewBox="0 0 24 24"><path d="M22 5.8c-.7.3-1.5.5-2.4.6.9-.5 1.5-1.3 1.8-2.3-.8.5-1.7.8-2.6 1a4.1 4.1 0 0 0-7 3.7A11.7 11.7 0 0 1 3.4 4.5a4.1 4.1 0 0 0 1.3 5.5c-.7 0-1.3-.2-1.9-.5v.1a4.1 4.1 0 0 0 3.3 4c-.6.2-1.2.2-1.9.1a4.1 4.1 0 0 0 3.8 2.8A8.3 8.3 0 0 1 2 18.2 11.7 11.7 0 0 0 8.3 20c7.6 0 11.7-6.3 11.7-11.7v-.5c.8-.6 1.5-1.3 2-2z"/></svg>
        </a>
        <a class="up-ft-social" href="${links.linkedin}" target="_blank" rel="noopener noreferrer" aria-label="LinkedIn">
          <svg viewBox="0 0 24 24"><path d="M6.9 8.5H3.6V19h3.3V8.5zM5.2 3.5a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8zM20.4 12.7c0-2.9-1.5-4.4-3.8-4.4-1.7 0-2.6.9-3 1.6V8.5h-3.3V19h3.3v-5.5c0-1.4.3-2.8 2-2.8s1.7 1.6 1.7 2.9V19h3.3v-6.3z"/></svg>
        </a>
        <a class="up-ft-social" href="${links.youtube}" target="_blank" rel="noopener noreferrer" aria-label="YouTube">
          <svg viewBox="0 0 24 24"><path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9A28 28 0 0 0 2 12a28 28 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28 28 0 0 0 22 12a28 28 0 0 0-.4-4.8zM10 15.2V8.8L15.5 12 10 15.2z"/></svg>
        </a>
        <a class="up-ft-social" href="${links.instagram}" target="_blank" rel="noopener noreferrer" aria-label="Instagram">
          <svg viewBox="0 0 24 24"><path d="M12 7.2A4.8 4.8 0 1 0 16.8 12 4.8 4.8 0 0 0 12 7.2zm0 7.9A3.1 3.1 0 1 1 15.1 12 3.1 3.1 0 0 1 12 15.1zm6.1-8.1a1.1 1.1 0 1 1-1.1-1.1 1.1 1.1 0 0 1 1.1 1.1zM12 2.2c-2.7 0-3 0-4.1.1a7.3 7.3 0 0 0-2.4.5 4.9 4.9 0 0 0-1.8 1.1 4.9 4.9 0 0 0-1.1 1.8 7.3 7.3 0 0 0-.5 2.4C2 9 2 9.3 2 12s0 3 .1 4.1a7.3 7.3 0 0 0 .5 2.4 4.9 4.9 0 0 0 1.1 1.8 4.9 4.9 0 0 0 1.8 1.1 7.3 7.3 0 0 0 2.4.5c1.1.1 1.4.1 4.1.1s3 0 4.1-.1a7.3 7.3 0 0 0 2.4-.5 4.9 4.9 0 0 0 1.8-1.1 4.9 4.9 0 0 0 1.1-1.8 7.3 7.3 0 0 0 .5-2.4c.1-1.1.1-1.4.1-4.1s0-3-.1-4.1a7.3 7.3 0 0 0-.5-2.4 4.9 4.9 0 0 0-1.1-1.8 4.9 4.9 0 0 0-1.8-1.1 7.3 7.3 0 0 0-2.4-.5C15 2.2 14.7 2.2 12 2.2zm0 1.8c2.6 0 2.9 0 4 .1a5.4 5.4 0 0 1 1.8.3 3.2 3.2 0 0 1 1.9 1.9 5.4 5.4 0 0 1 .3 1.8c.1 1.1.1 1.4.1 4s0 2.9-.1 4a5.4 5.4 0 0 1-.3 1.8 3.2 3.2 0 0 1-1.9 1.9 5.4 5.4 0 0 1-1.8.3c-1.1.1-1.4.1-4 .1s-2.9 0-4-.1a5.4 5.4 0 0 1-1.8-.3 3.2 3.2 0 0 1-1.9-1.9 5.4 5.4 0 0 1-.3-1.8c-.1-1.1-.1-1.4-.1-4s0-2.9.1-4a5.4 5.4 0 0 1 .3-1.8 3.2 3.2 0 0 1 1.9-1.9 5.4 5.4 0 0 1 1.8-.3c1.1-.1 1.4-.1 4-.1z"/></svg>
        </a>
      </div>
      <div class="up-ft-links">
        <a href="${links.privacy}" target="_blank" rel="noopener noreferrer">Privacyverklaring</a>
        <a href="${links.helpdesk}" target="_blank" rel="noopener noreferrer">Ufora helpdesk</a>
        <span class="up-ft-copy">© Universiteit Gent</span>
      </div>
    `;

    wrap.appendChild(bottomRow);
    footer.appendChild(wrap);
    document.body.appendChild(footer);
  }

  function applyAll() {
    if (!isMainHomepage()) return;
    const { homepage, coursesWidget, announcementsWidget, linksWidget, linksAnchors, footerBlocks } =
      findHomepageWidgets();
    applyFooterFix(homepage, linksWidget, linksAnchors, footerBlocks);
    applyWidgetSplit(homepage, coursesWidget, announcementsWidget);
    applyHomeHeader(homepage, coursesWidget, announcementsWidget);
  }

  function scheduleApply() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(applyAll, 220);
  }

  function init() {
    if (!isMainHomepage()) return;
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['settings', 'pinnedHomeTools', 'headerPinVersion', 'discoveredTools'], (data) => {
        if (chrome.runtime.lastError) return;
        const s = data.settings || {};
        settings = {
          homeSplitTabs: s.homeSplitTabs !== false,
          homeDefaultTab: s.homeDefaultTab === 'announcements' ? 'announcements' : 'courses',
          homeFixFooter: s.homeFixFooter !== false,
          highlightActiveNav: s.highlightActiveNav !== false,
        };
        pinnedHomeTools =
          Array.isArray(data.pinnedHomeTools) && (data.headerPinVersion >= 2 || data.pinnedHomeTools.length > 0)
            ? data.pinnedHomeTools
            : [...DEFAULT_HOME_PINNED];
        cachedDiscovered = data.discoveredTools || {
          uforaTools: [],
          otherTools: [],
          homeTools: [],
          courseTools: [],
        };

        applyAll();
        window.addEventListener('resize', scheduleApply);

        const target = document.querySelector('.d2l-homepage') || document.body;
        if (target && typeof MutationObserver !== 'undefined') {
          const obs = new MutationObserver(scheduleApply);
          obs.observe(target, { childList: true, subtree: true });
          setTimeout(() => obs.disconnect(), 8000);
        }
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        let dirty = false;
        if (changes.settings?.newValue) {
          const s = changes.settings.newValue;
          settings = {
            homeSplitTabs: s.homeSplitTabs !== false,
            homeDefaultTab: s.homeDefaultTab === 'announcements' ? 'announcements' : 'courses',
            homeFixFooter: s.homeFixFooter !== false,
            highlightActiveNav: s.highlightActiveNav !== false,
          };
          dirty = true;
        }
        if (changes.pinnedHomeTools) {
          pinnedHomeTools = Array.isArray(changes.pinnedHomeTools.newValue)
            ? changes.pinnedHomeTools.newValue
            : [...DEFAULT_HOME_PINNED];
          dirty = true;
        }
        if (dirty) applyAll();
      });
    } catch {
      // Negeer
    }
  }

  init();
})();
