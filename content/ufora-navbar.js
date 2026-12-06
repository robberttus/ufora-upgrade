(() => {
  'use strict';

  const PINNED_ATTR = 'data-ufora-plus-pinned';
  const HIDDEN_ORIG_ATTR = 'data-ufora-plus-orig-hidden';
  const ACTIVE_ATTR = 'data-ufora-plus-active';
  const STYLE_ID = 'ufora-plus-navbar-style';
  const COURSE_ANDER_MENU_ID = 'ufora-plus-course-ander-menu';
  const SWITCHER_ID = 'ufora-plus-course-switcher';
  const SWITCHER_STYLE_ID = 'ufora-plus-switcher-style';
  const SWITCHER_BOUND_ATTR = 'data-ufora-plus-switcher-bound';
  const COURSES_CACHE_TTL_MS = 10 * 60 * 1000;
  const DEFAULT_COURSE_PINNED = ['Home', 'Inhoud', 'Agenda', 'Aankondigingen', 'Groepen'];
  const DEFAULT_HOME_PINNED = ['Vakken', 'Aankondigingen', 'Agenda'];
  const UFORA_TOOLS_REGEX = /^ufora[-\s]*tools$|^course\s*tools$/i;
  const OTHER_TOOLS_REGEX = /^overige\s*tools$|^other\s*tools$|^more\s*tools$/i;

  let pinnedTools = [...DEFAULT_COURSE_PINNED];
  let pinnedHomeTools = [...DEFAULT_HOME_PINNED];
  let cachedHomeNavItems = [];
  let cachedDiscovered = { uforaTools: [], otherTools: [], homeTools: [], courseTools: [] };
  let highlightActiveNav = true;
  let courseSwitcherEnabled = true;
  let homeSplitTabs = true;
  let homeDefaultTab = 'courses';
  let activeHomeTab = null;
  let cachedCourses = [];
  let coursesCachedAt = 0;
  let coursesFetchPromise = null;
  let switcherHideTimer = null;
  let syncTimer = null;

  function ensureNavbarStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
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

      [${ACTIVE_ATTR}="1"] {
        color: #ffffff !important;
        text-decoration: underline !important;
        text-underline-offset: 6px !important;
        text-decoration-thickness: 2px !important;
        font-weight: 600 !important;
      }

      .up-course-ander-btn {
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

      .up-course-ander-btn:hover {
        text-decoration: underline;
        text-underline-offset: 6px;
      }

      .up-course-ander-btn svg {
        width: 14px;
        height: 14px;
        transition: transform 0.14s ease;
      }

      .up-course-ander-btn[aria-expanded="true"] svg {
        transform: rotate(180deg);
      }

      #${COURSE_ANDER_MENU_ID} {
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

      #${COURSE_ANDER_MENU_ID}.is-open {
        display: block;
      }

      #${COURSE_ANDER_MENU_ID} a {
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

      #${COURSE_ANDER_MENU_ID} a:hover {
        background: #f1f5f9;
        color: #1e64c8;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  /**
   * Bepaalt of een navbar-link (href) overeenkomt met de huidige geopende Ufora-pagina.
   */
  function isUrlActiveForHref(href) {
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return false;
    try {
      const target = new URL(href, window.location.origin);
      if (target.hostname !== window.location.hostname) return false;

      const curPath = window.location.pathname.toLowerCase().replace(/\/+$/, '');
      const tgtPath = target.pathname.toLowerCase().replace(/\/+$/, '');
      if (!tgtPath) return false;

      if (curPath === tgtPath) return true;

      // Exacte match op /d2l/home of /d2l/home/<ou> (niet matchen als we op sub-tool zitten)
      if (/^\/d2l\/home(\/\d+)?$/i.test(tgtPath)) {
        return curPath === tgtPath;
      }

      // Brightspace tool-prefixes
      const toolPrefixes = [
        '/d2l/le/content/',
        '/d2l/le/calendar',
        '/d2l/lms/news/',
        '/d2l/lms/group/',
        '/d2l/lms/dropbox/',
        '/d2l/lms/quizzing/',
        '/d2l/lms/grades/',
        '/d2l/lms/survey/',
        '/d2l/lms/checklist/',
        '/d2l/lms/classlist/',
        '/d2l/le/userprogress/',
        '/d2l/lms/links/',
        '/d2l/lms/faq/',
        '/d2l/lms/competencies/',
        '/d2l/lms/rubrics/',
      ];

      for (const prefix of toolPrefixes) {
        if (curPath.startsWith(prefix) && tgtPath.startsWith(prefix)) {
          return true;
        }
      }

      // Discussies hebben vorm /d2l/le/<ou>/discussions/...
      if (/\/discussions\//i.test(curPath) && /\/discussions\//i.test(tgtPath)) {
        return true;
      }

      return false;
    } catch {
      return false;
    }
  }

  function applyActiveHighlight(navContainer, uforaGroup, otherGroup, uforaItems, otherItems) {
    const header = document.querySelector('header') || document.body;
    if (!header) return;

    // Verwijder eerst alle vorige markeringen
    const prevMarked = queryAllDeep(header, `[${ACTIVE_ATTR}="1"]`);
    for (const el of prevMarked) el.removeAttribute(ACTIVE_ATTR);

    if (!highlightActiveNav) return;
    ensureNavbarStyles();

    const container =
      navContainer ||
      queryAllDeep(header, '.d2l-navigation-s-main-wrapper')[0] ||
      header;

    // 1. Controleer alle directe links in de blauwe headerbalk (incl. vastgemaakte items)
    let matchedDirect = false;
    const directItems = container.querySelectorAll('.d2l-navigation-s-item');
    for (const item of directItems) {
      if (item === uforaGroup || item === otherGroup) continue;
      if (item.getAttribute('data-ufora-plus-home-nav') === '1') continue;
      if (window.getComputedStyle(item).display === 'none') continue;
      const a = item.querySelector('a.d2l-navigation-s-link, a[href]');
      if (!a) continue;
      if (isUrlActiveForHref(a.getAttribute('href') || a.href)) {
        a.setAttribute(ACTIVE_ATTR, '1');
        matchedDirect = true;
      }
    }

    // 2. Als de huidige pagina een tool uit een uitklapmenu is die niet vastgemaakt staat,
    // onderstreep dan de naam van dat uitklapmenu (bv. "Ufora-tools")
    if (!matchedDirect) {
      const checkGroup = (groupEl, items) => {
        if (!groupEl || window.getComputedStyle(groupEl).display === 'none') return;
        const hasActiveChild = items.some((it) => isUrlActiveForHref(it.href));
        if (hasActiveChild) {
          const triggerLabel =
            groupEl.querySelector('.d2l-navigation-s-group-text') ||
            groupEl.querySelector('.d2l-dropdown-opener') ||
            groupEl.querySelector('button');
          if (triggerLabel) triggerLabel.setAttribute(ACTIVE_ATTR, '1');
        }
      };
      checkGroup(uforaGroup, uforaItems || []);
      checkGroup(otherGroup, otherItems || []);
    }
  }

  /**
   * Doorzoekt zowel normale DOM als open Shadow DOM-roots (Brightspace gebruikt veel d2l- webcomponents).
   */
  function queryAllDeep(root, selector, results = []) {
    if (!root) return results;
    try {
      const matched = root.querySelectorAll(selector);
      for (const el of matched) results.push(el);
    } catch {
      // Negeer ongeldige selector op bepaalde nodes
    }
    const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
    for (const el of all) {
      if (el.shadowRoot) {
        queryAllDeep(el.shadowRoot, selector, results);
      }
    }
    return results;
  }

  function getGroupLabel(groupEl) {
    // Brightspace gebruikt .d2l-navigation-s-group-text of button/span binnen de dropdown-trigger
    const labelEl =
      groupEl.querySelector('.d2l-navigation-s-group-text') ||
      groupEl.querySelector('.d2l-dropdown-opener') ||
      groupEl.querySelector('button') ||
      groupEl.querySelector('span');
    return (labelEl?.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function extractMenuItemsFromGroup(groupEl) {
    const items = [];
    const seen = new Set();

    // 1. D2L webcomponent menu items: <d2l-menu-item-link text="Opdrachten" href="...">
    const d2lLinks = queryAllDeep(groupEl, 'd2l-menu-item-link');
    for (const el of d2lLinks) {
      const text = (el.getAttribute('text') || el.textContent || '').replace(/\s+/g, ' ').trim();
      const href = el.getAttribute('href') || '';
      const target = el.getAttribute('target') || '';
      if (!text || !href) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ text, href, target, sourceEl: el });
    }

    // 2. Klassieke ankers in Brightspace dropdowns (<a href="...">)
    const anchors = queryAllDeep(
      groupEl,
      'd2l-dropdown-content a[href], d2l-menu a[href], .d2l-navigation-s-group-wrapper a[href]'
    );
    for (const a of anchors) {
      const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
      const href = a.getAttribute('href') || '';
      const target = a.getAttribute('target') || '';
      if (!text || !href || href.startsWith('#') || href.startsWith('javascript:')) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const sourceEl = a.closest('li, d2l-menu-item, d2l-menu-item-link') || a;
      items.push({ text, href, target, sourceEl });
    }

    return items;
  }

  function findNavbarDropdownGroups() {
    const header = document.querySelector('header') || document.body;
    if (!header) return { uforaGroup: null, otherGroup: null };

    // Zoek alle dropdown-items in de cursusnavigatiebalk
    const candidates = queryAllDeep(
      header,
      '.d2l-navigation-s-item, d2l-navigation-s-group, d2l-dropdown'
    );

    let uforaGroup = null;
    let otherGroup = null;

    for (const el of candidates) {
      // Sla geneste dropdowns over als de parent .d2l-navigation-s-item al de groep is
      const container = el.closest('.d2l-navigation-s-item') || el;
      const label = getGroupLabel(container);
      if (!label) continue;

      if (!uforaGroup && UFORA_TOOLS_REGEX.test(label)) {
        uforaGroup = container;
      } else if (!otherGroup && OTHER_TOOLS_REGEX.test(label)) {
        otherGroup = container;
      }
    }

    return { uforaGroup, otherGroup };
  }

  function persistDiscoveredTools(uforaNames, otherNames) {
    const mergeUnique = (prev, next) => {
      const seen = new Set(prev.map((x) => x.toLowerCase()));
      const out = [...prev];
      for (const name of next) {
        const clean = name.trim();
        if (!clean || seen.has(clean.toLowerCase())) continue;
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
      return out;
    };

    const nextUfora = mergeUnique(cachedDiscovered.uforaTools || [], uforaNames);
    const nextOther = mergeUnique(cachedDiscovered.otherTools || [], otherNames);

    const changed =
      nextUfora.length !== (cachedDiscovered.uforaTools || []).length ||
      nextOther.length !== (cachedDiscovered.otherTools || []).length;

    if (changed) {
      cachedDiscovered = {
        ...cachedDiscovered,
        uforaTools: nextUfora,
        otherTools: nextOther,
      };
      try {
        if (chrome?.runtime?.id) {
          chrome.storage.local.set({ discoveredTools: cachedDiscovered });
        }
      } catch {
        // Negeer
      }
    }
  }

  function buildPinnedNavItem(item) {
    const wrapper = document.createElement('div');
    wrapper.className = 'up-nav-item';
    wrapper.setAttribute(PINNED_ATTR, '1');
    wrapper.style.cssText =
      'display:inline-flex!important;align-items:center!important;visibility:visible!important;opacity:1!important;margin-right:24px!important;flex-shrink:0!important;';

    const link = document.createElement('a');
    link.className = 'up-nav-link';
    link.href = item.href;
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
    wrapper.appendChild(link);
    return wrapper;
  }

  function closeCourseAnderMenu() {
    const menu = document.getElementById(COURSE_ANDER_MENU_ID);
    if (menu) menu.classList.remove('is-open');
    document.querySelectorAll('.up-course-ander-btn[aria-expanded="true"]').forEach((b) => {
      b.setAttribute('aria-expanded', 'false');
    });
  }

  function buildCourseAnderDropdown(remainingItems, isActive) {
    const wrapper = document.createElement('div');
    wrapper.className = 'up-nav-item';
    wrapper.setAttribute(PINNED_ATTR, '1');
    wrapper.style.cssText =
      'display:inline-flex!important;align-items:center!important;visibility:visible!important;opacity:1!important;margin-right:24px!important;flex-shrink:0!important;';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'up-course-ander-btn';
    btn.style.cssText =
      'display:inline-flex!important;align-items:center!important;gap:5px!important;background:transparent!important;border:none!important;color:#ffffff!important;font-family:inherit!important;font-size:0.95rem!important;font-weight:400;padding:4px 0!important;cursor:pointer!important;white-space:nowrap!important;';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    if (isActive && highlightActiveNav) {
      btn.setAttribute(ACTIVE_ATTR, '1');
    }
    btn.innerHTML =
      '<span>Ander</span><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5.5 7.5L10 12L14.5 7.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      let menu = document.getElementById(COURSE_ANDER_MENU_ID);
      const isAlreadyOpen = menu && menu.classList.contains('is-open');
      closeCourseAnderMenu();
      if (isAlreadyOpen) return;

      if (!menu) {
        menu = document.createElement('div');
        menu.id = COURSE_ANDER_MENU_ID;
        menu.setAttribute('role', 'menu');
        document.body.appendChild(menu);
      }

      menu.textContent = '';
      for (const it of remainingItems) {
        const a = document.createElement('a');
        a.href = it.href;
        a.textContent = it.text;
        a.setAttribute('role', 'menuitem');
        if (it.target) {
          a.target = it.target;
          if (it.target === '_blank') a.rel = 'noopener noreferrer';
        }
        if (it.onClick) {
          a.addEventListener('click', (ev) => {
            ev.preventDefault();
            closeCourseAnderMenu();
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
    const menu = document.getElementById(COURSE_ANDER_MENU_ID);
    if (!menu || !menu.classList.contains('is-open')) return;
    if (menu.contains(e.target)) return;
    if (e.target?.closest?.('.up-course-ander-btn')) return;
    closeCourseAnderMenu();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeCourseAnderMenu();
  });

  function persistDiscoveredCourseTools(names) {
    const prev = Array.isArray(cachedDiscovered.courseTools) ? cachedDiscovered.courseTools : [];
    const seen = new Set(prev.map((x) => x.toLowerCase()));
    const next = [...prev];
    for (const name of names) {
      const clean = (name || '').trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      next.push(clean);
    }
    if (next.length !== prev.length) {
      cachedDiscovered = { ...cachedDiscovered, courseTools: next };
      try {
        if (chrome?.runtime?.id) {
          chrome.storage.local.set({ discoveredTools: cachedDiscovered });
        }
      } catch {
        // Negeer
      }
    }
  }

  function findCourseNavContainer() {
    const header = document.querySelector('header') || document.body;
    if (!header) return null;

    const allItems = queryAllDeep(header, '.d2l-navigation-s-item');
    for (const item of allItems) {
      if (item.getAttribute(PINNED_ATTR) === '1') continue;
      if (item.parentElement) {
        const st = window.getComputedStyle(item.parentElement);
        const r = item.parentElement.getBoundingClientRect();
        if (st.display !== 'none' && r.width > 0 && r.height > 0) {
          return item.parentElement;
        }
      }
    }
    return null;
  }

  function persistDiscoveredHomeTools(names, navItems = null) {
    const prev = Array.isArray(cachedDiscovered.homeTools) ? cachedDiscovered.homeTools : [];
    const seen = new Set(prev.map((x) => x.toLowerCase()));
    const next = [...prev];
    for (const name of names) {
      const clean = (name || '').trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      next.push(clean);
    }

    const updates = {};
    if (next.length !== prev.length) {
      cachedDiscovered = { ...cachedDiscovered, homeTools: next };
      updates.discoveredTools = cachedDiscovered;
    }
    if (Array.isArray(navItems) && navItems.length > 0) {
      const mergedMap = new Map();
      for (const it of [...cachedHomeNavItems, ...navItems]) {
        const key = (it?.text || '').trim().toLowerCase();
        if (!key || !it.href) continue;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, { text: it.text.trim(), href: it.href, target: it.target || '' });
        }
      }
      const nextCache = Array.from(mergedMap.values());
      if (nextCache.length !== cachedHomeNavItems.length) {
        cachedHomeNavItems = nextCache;
        updates.cachedHomeNavItems = nextCache;
      }
    }

    if (Object.keys(updates).length > 0) {
      try {
        if (chrome?.runtime?.id) {
          chrome.storage.local.set(updates);
        }
      } catch {
        // Negeer
      }
    }
  }

  function getResolvedHomeTab() {
    if (activeHomeTab === 'courses' || activeHomeTab === 'announcements') return activeHomeTab;
    try {
      const h = (window.location.hash || '').toLowerCase();
      if (h === '#vakken') return 'courses';
      if (h === '#aankondigingen') return 'announcements';
      const saved = sessionStorage.getItem('ufora_plus_home_active_tab');
      if (saved === 'courses' || saved === 'announcements') return saved;
    } catch {
      // Negeer
    }
    return homeDefaultTab === 'announcements' ? 'announcements' : 'courses';
  }

  function renderPinnedItems() {
    ensureNavbarStyles();
    closeCourseAnderMenu();

    const navContainer = findCourseNavContainer();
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

    // 1. Verwijder eerder geïnjecteerde items en herstel originele
    navContainer.querySelectorAll(`[${PINNED_ATTR}="1"]`).forEach((el) => el.remove());
    navContainer.querySelectorAll(`[${HIDDEN_ORIG_ATTR}="1"]`).forEach((el) => {
      el.style.removeProperty('display');
      el.removeAttribute(HIDDEN_ORIG_ATTR);
    });

    // 2. Verzamel alle originele directe links én alle dropdown-items
    const origChildren = Array.from(navContainer.children).filter(
      (c) => c.getAttribute(PINNED_ATTR) !== '1' && c.classList?.contains('d2l-navigation-s-item')
    );

    const courseId = getCurrentCourseId();
    const isCoursePage = Boolean(courseId);
    const onHomePage = isOnUforaHome();

    const extractedOrig = [];
    const seenOrig = new Set();
    const collectOrig = (text, href, target = '') => {
      const clean = (text || '').replace(/\s+/g, ' ').trim();
      if (!clean || !href || href.startsWith('#') || href.startsWith('javascript:')) return;
      const key = clean.toLowerCase();
      if (seenOrig.has(key)) return;
      seenOrig.add(key);
      extractedOrig.push({ text: clean, href, target });
    };

    for (const child of origChildren) {
      const d2lMenuLinks = queryAllDeep(child, 'd2l-menu-item-link');
      const hasDropdown =
        d2lMenuLinks.length > 0 ||
        Boolean(child.querySelector('d2l-dropdown, d2l-menu, .d2l-navigation-s-group-text'));

      if (hasDropdown) {
        for (const it of extractMenuItemsFromGroup(child)) {
          collectOrig(it.text, it.href, it.target);
        }
      } else {
        const a = child.querySelector('a.d2l-navigation-s-link, a[href]');
        if (a) {
          collectOrig(a.textContent, a.getAttribute('href'), a.getAttribute('target') || '');
        }
      }
    }

    const allItems = [];
    const seen = new Set();
    const addItem = (item) => {
      const clean = (item.text || '').replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      allItems.push({ ...item, text: clean });
    };

    if (isCoursePage) {
      // === ALGEMENE VAK-HEADER ===
      addItem({ text: 'Home', href: `/d2l/home/${courseId}`, target: '' });
      for (const it of extractedOrig) {
        if (/^ufora$/i.test(it.text)) {
          // Als gesplitste homepagina aanstaat verwijst 'Ufora' naar de ingestelde home-startpagina
          addItem({
            text: 'Ufora',
            href: homeSplitTabs ? '/d2l/home#default' : '/d2l/home',
            target: '',
          });
        } else {
          addItem(it);
        }
      }
      if (allItems.length === 0) return;
      persistDiscoveredCourseTools(allItems.map((i) => i.text));
    } else {
      // === ALGEMENE NIET-VAK / HOMEPAGINA-HEADER (identiek op home, agenda, aankondigingen, ...) ===
      const curTab = getResolvedHomeTab();
      if (homeSplitTabs) {
        addItem({
          text: 'Vakken',
          href: '/d2l/home#vakken',
          target: '',
          isActive: onHomePage && curTab === 'courses',
          onClick: onHomePage
            ? () => {
                activeHomeTab = 'courses';
                window.dispatchEvent(new CustomEvent('ufora-plus:set-home-tab', { detail: { tab: 'courses' } }));
                renderPinnedItems();
              }
            : null,
        });
        addItem({
          text: 'Aankondigingen',
          href: '/d2l/home#aankondigingen',
          target: '',
          isActive:
            (onHomePage && curTab === 'announcements') ||
            window.location.pathname.toLowerCase().startsWith('/d2l/lms/news/'),
          onClick: onHomePage
            ? () => {
                activeHomeTab = 'announcements';
                window.dispatchEvent(
                  new CustomEvent('ufora-plus:set-home-tab', { detail: { tab: 'announcements' } })
                );
                renderPinnedItems();
              }
            : null,
        });
      } else {
        // Gesplitste homepagina staat uit -> 'Ufora' komt in de plaats en verwijst naar de algemene homepagina
        addItem({
          text: 'Ufora',
          href: '/d2l/home',
          target: '',
          isActive: onHomePage,
        });
      }

      // Voeg standaard Agenda toe indien niet in originele items aanwezig op een subpagina
      const combinedNonCourse = [...extractedOrig, ...cachedHomeNavItems];
      const hasAgenda = combinedNonCourse.some((x) => /^agenda$/i.test(x.text));
      if (!hasAgenda) {
        addItem({ text: 'Agenda', href: '/d2l/le/calendar/6606', target: '' });
      }

      for (const it of combinedNonCourse) {
        if (/^(vakken|aankondigingen)$/i.test(it.text) && homeSplitTabs) continue;
        if (/^ufora$/i.test(it.text)) {
          addItem({
            text: 'Ufora',
            href: homeSplitTabs ? '/d2l/home#default' : '/d2l/home',
            target: '',
            isActive: !homeSplitTabs && onHomePage,
          });
        } else {
          addItem(it);
        }
      }

      if (allItems.length === 0) return;
      persistDiscoveredHomeTools(
        extractedOrig.map((i) => i.text),
        extractedOrig
      );
    }

    // Verberg alle originele items (incl. Brightspace's eigen .d2l-navigation-s-more)
    const insertAnchor = origChildren[0] || navContainer.firstChild;
    for (const ch of origChildren) {
      ch.style.setProperty('display', 'none', 'important');
      ch.setAttribute(HIDDEN_ORIG_ATTR, '1');
    }
    navContainer.querySelectorAll('.d2l-navigation-s-more').forEach((m) => {
      m.style.setProperty('display', 'none', 'important');
      m.setAttribute(HIDDEN_ORIG_ATTR, '1');
    });

    let activePinnedList;
    if (isCoursePage) {
      activePinnedList = Array.isArray(pinnedTools) ? pinnedTools : DEFAULT_COURSE_PINNED;
    } else {
      activePinnedList = Array.isArray(pinnedHomeTools) ? [...pinnedHomeTools] : [...DEFAULT_HOME_PINNED];
      // Als gesplitste homepagina uitstaat en gebruiker had Vakken/Aankondigingen vast maar nog geen Ufora, toon Ufora automatisch
      if (!homeSplitTabs) {
        const hasUfora = activePinnedList.some((x) => /^ufora$/i.test(x));
        const hadSplit = activePinnedList.some((x) => /^(vakken|aankondigingen)$/i.test(x));
        if (!hasUfora && hadSplit) {
          activePinnedList.unshift('Ufora');
        }
      }
    }

    const pinnedSet = new Set(
      activePinnedList.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean)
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

    const isItemActive = (item) => {
      if (typeof item.isActive === 'boolean') return item.isActive;
      return isUrlActiveForHref(item.href);
    };

    const actuallyPinnedKeys = new Set();
    const pinnedNodes = [];
    let matchedDirectActive = false;

    for (const item of wantedPinned) {
      const node = buildPinnedNavItem(item);
      const a = node.querySelector('a') || (node.tagName === 'A' ? node : null);
      if (a) {
        a.removeAttribute(ACTIVE_ATTR);
        if (highlightActiveNav && isItemActive(item)) {
          a.setAttribute(ACTIVE_ATTR, '1');
          matchedDirectActive = true;
        }
      }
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

    const remaining = allItems.filter((it) => !actuallyPinnedKeys.has(it.text.toLowerCase()));
    if (remaining.length > 0) {
      const anderActive = !matchedDirectActive && remaining.some((it) => isItemActive(it));
      let anderEl = buildCourseAnderDropdown(remaining, anderActive);
      navContainer.insertBefore(anderEl, insertAnchor);

      while (pinnedNodes.length > 0 && isOverflowing()) {
        const last = pinnedNodes.pop();
        last.node.remove();
        actuallyPinnedKeys.delete(last.key);
      }

      const finalRemaining = allItems.filter((it) => !actuallyPinnedKeys.has(it.text.toLowerCase()));
      if (finalRemaining.length !== remaining.length) {
        anderEl.remove();
        const finalAnderActive =
          !matchedDirectActive && finalRemaining.some((it) => isItemActive(it));
        navContainer.insertBefore(buildCourseAnderDropdown(finalRemaining, finalAnderActive), insertAnchor);
      }
    }
  }

  /* ==========================================================================
     Hover-vakswitcher op UGent-logo & huidig geopend vak
     ========================================================================== */

  function getCurrentCourseId() {
    const path = window.location.pathname;
    const patterns = [
      /\/d2l\/home\/(\d+)/i,
      /\/d2l\/le\/content\/(\d+)/i,
      /\/d2l\/le\/calendar\/(\d+)/i,
      /\/d2l\/le\/(\d+)\//i,
    ];
    for (const re of patterns) {
      const m = re.exec(path);
      if (m && m[1] !== '6606') return m[1];
    }
    const ouParam = new URLSearchParams(window.location.search).get('ou');
    if (ouParam && /^\d+$/.test(ouParam) && ouParam !== '6606') return ouParam;
    return null;
  }

  function isOnUforaHome() {
    const path = window.location.pathname.toLowerCase().replace(/\/+$/, '');
    return path === '/d2l/home' || path === '/d2l/home/6606';
  }

  function ensureSwitcherStyles() {
    if (document.getElementById(SWITCHER_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = SWITCHER_STYLE_ID;
    style.textContent = `
      #${SWITCHER_ID} {
        position: fixed;
        z-index: 2147483640;
        display: none;
        width: 340px;
        max-width: calc(100vw - 24px);
        background: #ffffff;
        border: 1px solid #d8e1ec;
        border-radius: 12px;
        box-shadow: 0 14px 36px rgba(15, 23, 42, 0.18), 0 2px 8px rgba(15, 23, 42, 0.08);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #0f172a;
        overflow: hidden;
      }

      #${SWITCHER_ID}.is-open {
        display: block;
      }

      #${SWITCHER_ID} .up-sw-home {
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 11px 14px;
        text-decoration: none;
        color: #0f172a;
        font-size: 13.5px;
        font-weight: 600;
        border-bottom: 1px solid #e2e8f0;
        background: #f8fafc;
        transition: background 0.12s ease, color 0.12s ease;
      }

      #${SWITCHER_ID} .up-sw-home:hover {
        background: #eef4fc;
        color: #1e64c8;
      }

      #${SWITCHER_ID} .up-sw-home.is-current {
        color: #1e64c8;
        background: #e8f0fe;
      }

      #${SWITCHER_ID} .up-sw-home svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
      }

      #${SWITCHER_ID} .up-sw-search-wrap {
        padding: 8px 10px;
        border-bottom: 1px solid #eef2f7;
      }

      #${SWITCHER_ID} .up-sw-search {
        width: 100%;
        box-sizing: border-box;
        border: 1px solid #cbd5e1;
        border-radius: 7px;
        padding: 6px 10px;
        font-size: 12.5px;
        color: #0f172a;
        background: #ffffff;
        outline: none;
      }

      #${SWITCHER_ID} .up-sw-search:focus {
        border-color: #1e64c8;
        box-shadow: 0 0 0 2px rgba(30, 100, 200, 0.14);
      }

      #${SWITCHER_ID} .up-sw-list {
        max-height: 360px;
        overflow-y: auto;
        padding: 6px;
      }

      #${SWITCHER_ID} .up-sw-section-label {
        font-size: 10.5px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #64748b;
        padding: 6px 8px 4px;
      }

      #${SWITCHER_ID} .up-sw-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 8px;
        text-decoration: none;
        color: #1e293b;
        font-size: 13px;
        line-height: 1.35;
        transition: background 0.1s ease, color 0.1s ease;
      }

      #${SWITCHER_ID} .up-sw-item:hover {
        background: #f1f5f9;
        color: #1e64c8;
      }

      #${SWITCHER_ID} .up-sw-item.is-current {
        background: #e8f0fe;
        color: #1e64c8;
        font-weight: 600;
      }

      #${SWITCHER_ID} .up-sw-name {
        flex: 1;
        min-width: 0;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      #${SWITCHER_ID} .up-sw-badge {
        font-size: 10.5px;
        color: #64748b;
        flex-shrink: 0;
      }

      #${SWITCHER_ID} .up-sw-item.is-current .up-sw-badge {
        color: #1e64c8;
      }

      #${SWITCHER_ID} .up-sw-empty {
        padding: 16px 12px;
        text-align: center;
        font-size: 12.5px;
        color: #64748b;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  async function fetchEnrolledCourses() {
    if (coursesFetchPromise) return coursesFetchPromise;

    coursesFetchPromise = (async () => {
      const versions = ['1.45', '1.43', '1.40', '1.35', '1.25'];
      const courses = [];
      const seen = new Set();

      for (const ver of versions) {
        try {
          let bookmark = null;
          let worked = false;

          for (let page = 0; page < 4; page++) {
            const url = `/d2l/api/lp/${ver}/enrollments/myenrollments/?orgUnitTypeId=3&sortBy=-PinDate${
              bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''
            }`;
            const resp = await fetch(url, { credentials: 'include' });
            if (!resp.ok) break;
            worked = true;
            const data = await resp.json();
            const items = Array.isArray(data?.Items) ? data.Items : [];

            for (const item of items) {
              const ou = item?.OrgUnit;
              if (!ou?.Id || !ou?.Name) continue;
              if (item?.Access?.CanAccess === false) continue;
              const id = String(ou.Id);
              if (id === '6606' || seen.has(id)) continue;
              seen.add(id);
              courses.push({
                id,
                name: String(ou.Name).trim(),
                code: String(ou.Code || '').trim(),
                isPinned: Boolean(item.PinDate),
                isActive: item?.Access?.IsActive !== false,
              });
            }

            if (data?.PagingInfo?.HasMoreItems && data?.PagingInfo?.Bookmark) {
              bookmark = data.PagingInfo.Bookmark;
            } else {
              break;
            }
          }

          if (worked) break;
        } catch {
          // Probeer volgende API-versie
        }
      }

      if (courses.length > 0) {
        courses.sort((a, b) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          return a.name.localeCompare(b.name, 'nl');
        });
        cachedCourses = courses;
        coursesCachedAt = Date.now();
        try {
          if (chrome?.runtime?.id) {
            chrome.storage.local.set({ cachedCourses, coursesCachedAt });
          }
        } catch {
          // Negeer
        }
      }

      return cachedCourses;
    })().finally(() => {
      coursesFetchPromise = null;
    });

    return coursesFetchPromise;
  }

  function renderSwitcherContent(panel, filterText = '') {
    const listEl = panel.querySelector('.up-sw-list');
    if (!listEl) return;
    listEl.textContent = '';

    const currentId = getCurrentCourseId();
    const q = filterText.trim().toLowerCase();

    if (cachedCourses.length === 0 && coursesFetchPromise) {
      const loading = document.createElement('div');
      loading.className = 'up-sw-empty';
      loading.textContent = 'Vakken laden...';
      listEl.appendChild(loading);
      return;
    }

    const filtered = cachedCourses.filter((c) => {
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || (c.code && c.code.toLowerCase().includes(q));
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'up-sw-empty';
      empty.textContent = q ? 'Geen vakken gevonden.' : 'Geen vakken beschikbaar.';
      listEl.appendChild(empty);
      return;
    }

    const pinned = filtered.filter((c) => c.isPinned);
    const others = filtered.filter((c) => !c.isPinned);

    const appendGroup = (label, items) => {
      if (items.length === 0) return;
      if (label) {
        const lbl = document.createElement('div');
        lbl.className = 'up-sw-section-label';
        lbl.textContent = label;
        listEl.appendChild(lbl);
      }
      for (const course of items) {
        const a = document.createElement('a');
        a.className = 'up-sw-item';
        if (currentId && course.id === currentId) {
          a.classList.add('is-current');
        }
        a.href = `/d2l/home/${course.id}`;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'up-sw-name';
        nameSpan.textContent = course.name;
        a.appendChild(nameSpan);

        if (currentId && course.id === currentId) {
          const cur = document.createElement('span');
          cur.className = 'up-sw-badge';
          cur.textContent = 'Huidig';
          a.appendChild(cur);
        } else if (course.isPinned) {
          const pin = document.createElement('span');
          pin.className = 'up-sw-badge';
          pin.textContent = '★';
          pin.title = 'Vastgepind vak';
          a.appendChild(pin);
        }

        listEl.appendChild(a);
      }
    };

    if (pinned.length > 0 && others.length > 0) {
      appendGroup('Vastgepinde vakken', pinned);
      appendGroup('Overige vakken', others);
    } else {
      appendGroup(pinned.length > 0 ? 'Vastgepinde vakken' : 'Mijn vakken', filtered);
    }
  }

  function getOrCreateSwitcherPanel() {
    ensureSwitcherStyles();
    let panel = document.getElementById(SWITCHER_ID);
    if (panel) return panel;

    panel = document.createElement('div');
    panel.id = SWITCHER_ID;
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', 'Snelle vakswitcher');

    const homeLink = document.createElement('a');
    homeLink.className = 'up-sw-home';
    if (isOnUforaHome()) homeLink.classList.add('is-current');
    homeLink.href = '/d2l/home';
    homeLink.innerHTML =
      '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 9.5L10 3.5L17 9.5V16.5a1 1 0 0 1-1 1h-4v-5H8v5H4a1 1 0 0 1-1-1V9.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg><span>Ufora Home</span>';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'up-sw-search-wrap';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'up-sw-search';
    searchInput.placeholder = 'Zoek vak...';
    searchInput.addEventListener('input', () => {
      renderSwitcherContent(panel, searchInput.value);
    });
    searchWrap.appendChild(searchInput);

    const listEl = document.createElement('div');
    listEl.className = 'up-sw-list';

    panel.append(homeLink, searchWrap, listEl);

    panel.addEventListener('mouseenter', () => {
      if (switcherHideTimer) {
        clearTimeout(switcherHideTimer);
        switcherHideTimer = null;
      }
    });

    panel.addEventListener('mouseleave', () => {
      scheduleHideSwitcher();
    });

    document.body.appendChild(panel);
    return panel;
  }

  function scheduleHideSwitcher() {
    if (switcherHideTimer) clearTimeout(switcherHideTimer);
    switcherHideTimer = setTimeout(() => {
      const panel = document.getElementById(SWITCHER_ID);
      if (panel) panel.classList.remove('is-open');
    }, 180);
  }

  function openSwitcherForTrigger(triggerEl) {
    if (!courseSwitcherEnabled) return;
    if (switcherHideTimer) {
      clearTimeout(switcherHideTimer);
      switcherHideTimer = null;
    }

    const panel = getOrCreateSwitcherPanel();
    const searchWrap = panel.querySelector('.up-sw-search-wrap');
    const searchInput = panel.querySelector('.up-sw-search');
    if (searchWrap) {
      searchWrap.style.display = cachedCourses.length > 5 ? '' : 'none';
    }

    const rect = triggerEl.getBoundingClientRect();
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - 352));
    const top = Math.max(8, rect.bottom + 6);
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;

    renderSwitcherContent(panel, searchInput ? searchInput.value : '');
    panel.classList.add('is-open');

    const isStale = !coursesCachedAt || Date.now() - coursesCachedAt > COURSES_CACHE_TTL_MS;
    if (cachedCourses.length === 0 || isStale) {
      fetchEnrolledCourses().then(() => {
        if (searchWrap) {
          searchWrap.style.display = cachedCourses.length > 5 ? '' : 'none';
        }
        renderSwitcherContent(panel, searchInput ? searchInput.value : '');
      });
    }
  }

  function bindCourseSwitcherTriggers() {
    const existingPanel = document.getElementById(SWITCHER_ID);
    if (!courseSwitcherEnabled) {
      if (existingPanel) existingPanel.remove();
      return;
    }

    const header = document.querySelector('header') || document.body;
    if (!header) return;

    const triggers = queryAllDeep(
      header,
      '.d2l-navigation-s-header-logo-area, .d2l-navigation-s-logo-wrapper, .d2l-navigation-s-title-container, d2l-navigation-link-image'
    );

    for (const el of triggers) {
      if (el.getAttribute(SWITCHER_BOUND_ATTR) === '1') continue;
      el.setAttribute(SWITCHER_BOUND_ATTR, '1');
      el.addEventListener('mouseenter', () => openSwitcherForTrigger(el));
      el.addEventListener('mouseleave', scheduleHideSwitcher);
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const panel = document.getElementById(SWITCHER_ID);
      if (panel) panel.classList.remove('is-open');
    }
  });

  function scheduleRender() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      renderPinnedItems();
      bindCourseSwitcherTriggers();
    }, 250);
  }

  function init() {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(
        [
          'pinnedNavbarTools',
          'pinnedHomeTools',
          'headerPinVersion',
          'cachedHomeNavItems',
          'discoveredTools',
          'settings',
          'cachedCourses',
          'coursesCachedAt',
        ],
        (data) => {
          if (chrome.runtime.lastError) return;
          pinnedTools =
            Array.isArray(data.pinnedNavbarTools) && (data.headerPinVersion >= 2 || data.pinnedNavbarTools.length > 0)
              ? data.pinnedNavbarTools
              : [...DEFAULT_COURSE_PINNED];
          pinnedHomeTools =
            Array.isArray(data.pinnedHomeTools) && (data.headerPinVersion >= 2 || data.pinnedHomeTools.length > 0)
              ? data.pinnedHomeTools
              : [...DEFAULT_HOME_PINNED];
          cachedHomeNavItems = Array.isArray(data.cachedHomeNavItems) ? data.cachedHomeNavItems : [];
          cachedDiscovered = data.discoveredTools || {
            uforaTools: [],
            otherTools: [],
            homeTools: [],
            courseTools: [],
          };
          highlightActiveNav = data.settings?.highlightActiveNav !== false;
          courseSwitcherEnabled = data.settings?.courseSwitcherEnabled !== false;
          homeSplitTabs = data.settings?.homeSplitTabs !== false;
          homeDefaultTab = data.settings?.homeDefaultTab === 'announcements' ? 'announcements' : 'courses';

          window.addEventListener('ufora-plus:home-tab-changed', (ev) => {
            if (ev.detail?.tab) {
              activeHomeTab = ev.detail.tab;
              renderPinnedItems();
            }
          });
          cachedCourses = Array.isArray(data.cachedCourses) ? data.cachedCourses : [];
          coursesCachedAt = Number(data.coursesCachedAt) || 0;

          renderPinnedItems();
          bindCourseSwitcherTriggers();
          window.addEventListener('resize', scheduleRender);

          // Preload vakken stil op de achtergrond zodat hover direct werkt
          if (
            courseSwitcherEnabled &&
            (cachedCourses.length === 0 || Date.now() - coursesCachedAt > COURSES_CACHE_TTL_MS)
          ) {
            fetchEnrolledCourses();
          }

          // Brightspace bouwt de navigatiebalk soms asynchroon op; observeer kortstondig
          const header = document.querySelector('header') || document.body;
          if (header && typeof MutationObserver !== 'undefined') {
            const observer = new MutationObserver(scheduleRender);
            observer.observe(header, { childList: true, subtree: true });
            setTimeout(() => observer.disconnect(), 8000);
          }
        }
      );

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        let shouldRerender = false;
        if (changes.pinnedNavbarTools) {
          pinnedTools = Array.isArray(changes.pinnedNavbarTools.newValue)
            ? changes.pinnedNavbarTools.newValue
            : [...DEFAULT_COURSE_PINNED];
          shouldRerender = true;
        }
        if (changes.pinnedHomeTools) {
          pinnedHomeTools = Array.isArray(changes.pinnedHomeTools.newValue)
            ? changes.pinnedHomeTools.newValue
            : [...DEFAULT_HOME_PINNED];
          shouldRerender = true;
        }
        if (changes.cachedCourses?.newValue) {
          cachedCourses = Array.isArray(changes.cachedCourses.newValue)
            ? changes.cachedCourses.newValue
            : [];
        }
        if (changes.settings?.newValue) {
          highlightActiveNav = changes.settings.newValue.highlightActiveNav !== false;
          courseSwitcherEnabled = changes.settings.newValue.courseSwitcherEnabled !== false;
          homeSplitTabs = changes.settings.newValue.homeSplitTabs !== false;
          homeDefaultTab =
            changes.settings.newValue.homeDefaultTab === 'announcements' ? 'announcements' : 'courses';
          shouldRerender = true;
        }
        if (shouldRerender) {
          renderPinnedItems();
          bindCourseSwitcherTriggers();
        }
      });
    } catch {
      // Negeer
    }
  }

  init();
})();
