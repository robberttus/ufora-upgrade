(() => {
  'use strict';

  const TAB_BAR_ID = 'ufora-plus-home-tabs';
  const STYLE_TABS_ID = 'ufora-plus-home-tabs-style';
  const STYLE_DROPDOWNS_ID = 'ufora-plus-home-dropdowns-style';
  const STYLE_FOOTER_ID = 'ufora-plus-home-footer-style';
  const SESSION_TAB_KEY = 'ufora_plus_home_active_tab';

  let settings = {
    homeSplitTabs: true,
    homeHideDropdowns: true,
    homeFixFooter: true,
  };

  let activeTab = 'courses'; // 'courses' | 'announcements'
  let syncTimer = null;

  try {
    const saved = sessionStorage.getItem(SESSION_TAB_KEY);
    if (saved === 'courses' || saved === 'announcements') {
      activeTab = saved;
    }
  } catch {
    // Negeer
  }

  /**
   * Controleert of we op de algemene Ufora-homepagina zitten (/d2l/home of /d2l/home/6606)
   * en niet op een individuele vak-homepagina (/d2l/home/<ander_ou_id>).
   */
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

  function getWidgetHeadingText(widget) {
    const heading =
      widget.querySelector('.d2l-widget-header h2') ||
      widget.querySelector('.d2l-widget-header .d2l-heading') ||
      widget.querySelector('.d2l-widget-header a') ||
      widget.querySelector('.d2l-widget-header') ||
      widget.querySelector('h2');
    return (heading?.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function findHomepageWidgets() {
    const homepage = document.querySelector('.d2l-homepage') || document.querySelector('.d2l-page-main') || document.body;
    if (!homepage) return { homepage: null, coursesWidget: null, announcementsWidget: null, footerWidgets: [] };

    const widgets = Array.from(homepage.querySelectorAll('.d2l-widget'));
    let coursesWidget = null;
    let announcementsWidget = null;
    const footerWidgets = [];

    for (const w of widgets) {
      const title = getWidgetHeadingText(w).toLowerCase();
      const textSample = (w.textContent || '').toLowerCase();

      // Detecteer "Mijn vakken" / Courses widget
      if (
        !coursesWidget &&
        (w.querySelector('d2l-my-courses, d2l-my-courses-container, d2l-enrollments, [class*="my-courses"]') ||
          /\b(mijn\s+vakken|vakken|my\s+courses|courses|opleidingsonderdelen)\b/i.test(title))
      ) {
        coursesWidget = w;
        continue;
      }

      // Detecteer "Aankondigingen" / Announcements widget
      if (
        !announcementsWidget &&
        (w.querySelector('a[href*="/d2l/lms/news/"], .d2l-news-list, [id*="news"]') ||
          /\b(aankondigingen|announcements|nieuws|mededelingen)\b/i.test(title))
      ) {
        announcementsWidget = w;
        continue;
      }

      // Detecteer eventuele UGent custom footer-widget onderaan
      if (
        (!title || /footer|contact|privacy|disclaimer/i.test(title)) &&
        (/universiteit\s+gent|ugent\.be|privacy|disclaimer|cookie|toegankelijkheid/i.test(textSample)) &&
        w.querySelectorAll('a[href]').length >= 2
      ) {
        footerWidgets.push(w);
      }
    }

    return { homepage, coursesWidget, announcementsWidget, footerWidgets };
  }

  /* ==========================================================================
     1. Uitklapmenu's op de homepagina verwijderen
     ========================================================================== */

  function applyHideDropdowns() {
    const existingStyle = document.getElementById(STYLE_DROPDOWNS_ID);

    if (!settings.homeHideDropdowns) {
      if (existingStyle) existingStyle.remove();
      document.querySelectorAll('[data-ufora-plus-hidden-dd="1"]').forEach((el) => {
        el.style.removeProperty('display');
        el.removeAttribute('data-ufora-plus-hidden-dd');
      });
      return;
    }

    if (!existingStyle) {
      const style = document.createElement('style');
      style.id = STYLE_DROPDOWNS_ID;
      style.textContent = `
        /* Verberg overbodige uitklapmenu's en pijltjes in homepagina-widgets */
        .d2l-homepage .d2l-widget-header d2l-dropdown,
        .d2l-homepage .d2l-widget-header d2l-dropdown-context-menu,
        .d2l-homepage .d2l-widget-header d2l-dropdown-more,
        .d2l-homepage .d2l-widget-header .d2l-homepage-header-menu-wrapper,
        .d2l-homepage .d2l-widget-header .d2l-widget-header-action,
        .d2l-homepage .d2l-widget-header d2l-button-icon,
        .d2l-homepage .d2l-widget-header d2l-icon[icon*="chevron"],
        .d2l-homepage .d2l-widget-header button[aria-haspopup],
        .d2l-homepage .d2l-widget-header [role="button"][aria-expanded],
        .d2l-homepage .d2l-homepage-header-wrapper d2l-dropdown-context-menu,
        .d2l-homepage .d2l-homepage-header-wrapper d2l-dropdown-more,
        .d2l-homepage .d2l-homepage-header-wrapper d2l-dropdown {
          display: none !important;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    // Verberg ook eventuele chevron-knoppen of dropdowns in open Shadow DOM van widget-headers
    const homepage = document.querySelector('.d2l-homepage') || document.body;
    const headers = homepage.querySelectorAll('.d2l-widget-header, .d2l-homepage-header-wrapper');
    for (const hdr of headers) {
      const shadowMenus = queryAllDeep(
        hdr,
        'd2l-dropdown, d2l-dropdown-context-menu, d2l-dropdown-more, d2l-button-icon, d2l-icon[icon*="chevron"], button[aria-haspopup]'
      );
      for (const el of shadowMenus) {
        el.style.setProperty('display', 'none', 'important');
        el.setAttribute('data-ufora-plus-hidden-dd', '1');
      }
    }
  }

  /* ==========================================================================
     2. Footer op de homepagina fixen
     ========================================================================== */

  function applyFooterFix(footerWidgets) {
    const existingStyle = document.getElementById(STYLE_FOOTER_ID);

    document.querySelectorAll('[data-ufora-plus-footer="1"]').forEach((el) => {
      el.removeAttribute('data-ufora-plus-footer');
    });

    if (!settings.homeFixFooter) {
      if (existingStyle) existingStyle.remove();
      return;
    }

    for (const fw of footerWidgets || []) {
      fw.setAttribute('data-ufora-plus-footer', '1');
    }

    if (!existingStyle) {
      const style = document.createElement('style');
      style.id = STYLE_FOOTER_ID;
      style.textContent = `
        /* Zorg dat de pagina altijd de volledige hoogte benut zodat de footer nooit zweeft */
        html {
          min-height: 100% !important;
        }
        body {
          min-height: 100vh !important;
          display: flex !important;
          flex-direction: column !important;
        }
        .d2l-page-main,
        .d2l-page-main-padding,
        .d2l-homepage {
          flex: 1 0 auto !important;
          width: 100% !important;
          box-sizing: border-box !important;
        }
        .d2l-homepage::after {
          content: "";
          display: table;
          clear: both;
        }

        /* Strakke, betrouwbare footer-uitlijning onderaan de homepagina */
        body > footer,
        .d2l-page-footer,
        .d2l-footer,
        .d2l-homepage-footer,
        [data-ufora-plus-footer="1"] {
          margin-top: auto !important;
          position: static !important;
          clear: both !important;
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
          border-top: 1px solid #e2e8f0 !important;
          background: #f8fafc !important;
          padding: 18px 24px !important;
          color: #475569 !important;
          overflow: visible !important;
        }

        body > footer ul,
        .d2l-page-footer ul,
        .d2l-footer ul,
        .d2l-homepage-footer ul,
        [data-ufora-plus-footer="1"] ul {
          display: flex !important;
          flex-wrap: wrap !important;
          align-items: center !important;
          gap: 8px 20px !important;
          list-style: none !important;
          margin: 0 !important;
          padding: 0 !important;
        }

        body > footer a,
        .d2l-page-footer a,
        .d2l-footer a,
        .d2l-homepage-footer a,
        [data-ufora-plus-footer="1"] a {
          color: #1e64c8 !important;
          text-decoration: none !important;
        }

        body > footer a:hover,
        .d2l-page-footer a:hover,
        .d2l-footer a:hover,
        .d2l-homepage-footer a:hover,
        [data-ufora-plus-footer="1"] a:hover {
          text-decoration: underline !important;
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }
  }

  /* ==========================================================================
     3. Vakken en Aankondigingen scheiden in twee menu's (tabs)
     ========================================================================== */

  function clearSplitTabs() {
    const bar = document.getElementById(TAB_BAR_ID);
    if (bar) bar.remove();
    const style = document.getElementById(STYLE_TABS_ID);
    if (style) style.remove();

    document.querySelectorAll('[data-ufora-plus-tab-hidden="1"]').forEach((el) => {
      el.style.removeProperty('display');
      el.removeAttribute('data-ufora-plus-tab-hidden');
    });
    document.querySelectorAll('[data-ufora-plus-fullcol="1"]').forEach((el) => {
      el.removeAttribute('data-ufora-plus-fullcol');
    });
  }

  function ensureTabsStyle() {
    if (document.getElementById(STYLE_TABS_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_TABS_ID;
    style.textContent = `
      #${TAB_BAR_ID} {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0 0 18px 0;
        padding: 6px;
        background: #f1f5f9;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        width: fit-content;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }

      #${TAB_BAR_ID} .up-home-tab {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        border: none;
        background: transparent;
        color: #475569;
        font-size: 14px;
        font-weight: 600;
        padding: 9px 18px;
        border-radius: 9px;
        cursor: pointer;
        transition: background 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
      }

      #${TAB_BAR_ID} .up-home-tab:hover {
        color: #0f172a;
        background: rgba(255, 255, 255, 0.65);
      }

      #${TAB_BAR_ID} .up-home-tab.is-active {
        background: #ffffff;
        color: #1e64c8;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1);
      }

      #${TAB_BAR_ID} .up-home-tab svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
      }

      [data-ufora-plus-fullcol="1"] {
        width: 100% !important;
        max-width: 100% !important;
        flex: 1 1 100% !important;
        float: none !important;
        padding-left: 0 !important;
        padding-right: 0 !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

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
      if (window.getComputedStyle(w).display !== 'none') return true;
    }
    return false;
  }

  function applySplitTabs(homepage, coursesWidget, announcementsWidget) {
    if (!settings.homeSplitTabs || !homepage || !coursesWidget || !announcementsWidget) {
      clearSplitTabs();
      return;
    }

    ensureTabsStyle();

    // Bouw tab-balk indien nog niet aanwezig
    let bar = document.getElementById(TAB_BAR_ID);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = TAB_BAR_ID;
      bar.setAttribute('role', 'tablist');
      bar.setAttribute('aria-label', 'Ufora Homepagina menu');

      const coursesBtn = document.createElement('button');
      coursesBtn.type = 'button';
      coursesBtn.className = 'up-home-tab';
      coursesBtn.dataset.tab = 'courses';
      coursesBtn.setAttribute('role', 'tab');
      coursesBtn.innerHTML =
        '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="2.5" y="3" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/><rect x="11.5" y="3" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/><rect x="2.5" y="11" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/><rect x="11.5" y="11" width="6" height="6" rx="1.4" stroke="currentColor" stroke-width="1.6"/></svg><span>Vakken</span>';

      const announcementsBtn = document.createElement('button');
      announcementsBtn.type = 'button';
      announcementsBtn.className = 'up-home-tab';
      announcementsBtn.dataset.tab = 'announcements';
      announcementsBtn.setAttribute('role', 'tab');
      announcementsBtn.innerHTML =
        '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M15.5 4.5v11L10.5 13H5.5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h5l5-2.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M6.5 13v2.75a1.25 1.25 0 0 0 2.5 0V13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg><span>Aankondigingen</span>';

      coursesBtn.addEventListener('click', () => {
        activeTab = 'courses';
        try { sessionStorage.setItem(SESSION_TAB_KEY, activeTab); } catch {}
        applyAll();
      });

      announcementsBtn.addEventListener('click', () => {
        activeTab = 'announcements';
        try { sessionStorage.setItem(SESSION_TAB_KEY, activeTab); } catch {}
        applyAll();
      });

      bar.append(coursesBtn, announcementsBtn);
      homepage.insertBefore(bar, homepage.firstChild);
    }

    // Update actieve tab-stijl
    bar.querySelectorAll('.up-home-tab').forEach((btn) => {
      const isAct = btn.dataset.tab === activeTab;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    // Reset eerdere kolom-aanpassingen
    const coursesCol = findColumnWrapper(coursesWidget, homepage);
    const announcementsCol = findColumnWrapper(announcementsWidget, homepage);
    const sameColumn = coursesCol && announcementsCol && coursesCol === announcementsCol;

    [coursesWidget, announcementsWidget, coursesCol, announcementsCol].forEach((el) => {
      if (!el) return;
      el.style.removeProperty('display');
      el.removeAttribute('data-ufora-plus-tab-hidden');
      el.removeAttribute('data-ufora-plus-fullcol');
    });

    const showWidget = activeTab === 'courses' ? coursesWidget : announcementsWidget;
    const hideWidget = activeTab === 'courses' ? announcementsWidget : coursesWidget;
    const showCol = activeTab === 'courses' ? coursesCol : announcementsCol;
    const hideCol = activeTab === 'courses' ? announcementsCol : coursesCol;

    // Verberg niet-gekozen sectie
    hideWidget.style.setProperty('display', 'none', 'important');
    hideWidget.setAttribute('data-ufora-plus-tab-hidden', '1');

    if (!sameColumn && hideCol && !hasOtherVisibleWidgets(hideCol, hideWidget)) {
      hideCol.style.setProperty('display', 'none', 'important');
      hideCol.setAttribute('data-ufora-plus-tab-hidden', '1');
    }

    // Geef de actieve sectie de volledige breedte
    if (showCol) {
      showCol.setAttribute('data-ufora-plus-fullcol', '1');
    }
    showWidget.style.removeProperty('display');
  }

  function applyAll() {
    if (!isMainHomepage()) return;
    const { homepage, coursesWidget, announcementsWidget, footerWidgets } = findHomepageWidgets();
    applyHideDropdowns();
    applySplitTabs(homepage, coursesWidget, announcementsWidget);
    applyFooterFix(footerWidgets);
  }

  function scheduleApply() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(applyAll, 200);
  }

  function init() {
    if (!isMainHomepage()) return;
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['settings'], (data) => {
        if (chrome.runtime.lastError) return;
        const s = data.settings || {};
        settings = {
          homeSplitTabs: s.homeSplitTabs !== false,
          homeHideDropdowns: s.homeHideDropdowns !== false,
          homeFixFooter: s.homeFixFooter !== false,
        };

        applyAll();

        // Brightspace laadt widgets soms asynchroon
        const target = document.querySelector('.d2l-homepage') || document.body;
        if (target && typeof MutationObserver !== 'undefined') {
          const obs = new MutationObserver(scheduleApply);
          obs.observe(target, { childList: true, subtree: true });
          setTimeout(() => obs.disconnect(), 8000);
        }
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes.settings?.newValue) return;
        const s = changes.settings.newValue;
        settings = {
          homeSplitTabs: s.homeSplitTabs !== false,
          homeHideDropdowns: s.homeHideDropdowns !== false,
          homeFixFooter: s.homeFixFooter !== false,
        };
        applyAll();
      });
    } catch {
      // Negeer
    }
  }

  init();
})();
