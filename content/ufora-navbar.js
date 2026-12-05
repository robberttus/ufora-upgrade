(() => {
  'use strict';

  const PINNED_ATTR = 'data-ufora-plus-pinned';
  const ACTIVE_ATTR = 'data-ufora-plus-active';
  const STYLE_ID = 'ufora-plus-navbar-style';
  const UFORA_TOOLS_REGEX = /^ufora[-\s]*tools$|^course\s*tools$/i;
  const OTHER_TOOLS_REGEX = /^overige\s*tools$|^other\s*tools$|^more\s*tools$/i;

  let pinnedTools = [];
  let cachedDiscovered = { uforaTools: [], otherTools: [] };
  let pinNavbarEnabled = true;
  let highlightActiveNav = true;
  let syncTimer = null;

  function ensureNavbarStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${ACTIVE_ATTR}="1"] {
        text-decoration: underline !important;
        text-underline-offset: 6px !important;
        text-decoration-thickness: 2px !important;
        font-weight: 600 !important;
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
      cachedDiscovered = { uforaTools: nextUfora, otherTools: nextOther };
      try {
        if (chrome?.runtime?.id) {
          chrome.storage.local.set({ discoveredTools: cachedDiscovered });
        }
      } catch {
        // Negeer
      }
    }
  }

  function buildPinnedNavItem(item, templateItem) {
    if (templateItem) {
      const clone = templateItem.cloneNode(true);
      clone.setAttribute(PINNED_ATTR, '1');
      clone.removeAttribute('id');

      const anchor = clone.querySelector('a') || (clone.tagName === 'A' ? clone : null);
      if (anchor) {
        anchor.href = item.href;
        if (item.target) {
          anchor.target = item.target;
          if (item.target === '_blank') anchor.rel = 'noopener noreferrer';
        } else {
          anchor.removeAttribute('target');
        }
        anchor.textContent = item.text;
        anchor.title = item.text;
        return clone;
      }
    }

    // Fallback: native-look Brightspace navbar item
    const wrapper = document.createElement('div');
    wrapper.className = 'd2l-navigation-s-item';
    wrapper.setAttribute(PINNED_ATTR, '1');
    wrapper.style.cssText = 'display:inline-flex;align-items:center;';

    const link = document.createElement('a');
    link.className = 'd2l-navigation-s-link';
    link.href = item.href;
    link.textContent = item.text;
    link.title = item.text;
    if (item.target) {
      link.target = item.target;
      if (item.target === '_blank') link.rel = 'noopener noreferrer';
    }
    link.style.cssText =
      'color:#ffffff;text-decoration:none;font-size:0.95rem;font-weight:400;padding:0 2px;white-space:nowrap;';
    wrapper.appendChild(link);
    return wrapper;
  }

  function renderPinnedItems() {
    const { uforaGroup, otherGroup } = findNavbarDropdownGroups();
    if (!uforaGroup && !otherGroup) {
      // Ook op de Ufora-startpagina (zonder cursus-dropdowns) wel het actieve menu onderstrepen
      applyActiveHighlight(null, null, null, [], []);
      return;
    }

    const uforaItems = uforaGroup ? extractMenuItemsFromGroup(uforaGroup) : [];
    const otherItems = otherGroup ? extractMenuItemsFromGroup(otherGroup) : [];

    // Sla ontdekte items op zodat alle Ufora-tools & Overige tools zichtbaar worden in de instellingen
    if (uforaItems.length > 0 || otherItems.length > 0) {
      persistDiscoveredTools(
        uforaItems.map((i) => i.text),
        otherItems.map((i) => i.text)
      );
    }

    const anchorGroup = uforaGroup || otherGroup;
    const navContainer = anchorGroup.parentElement;
    if (!navContainer) return;

    // Verwijder eerder vastgemaakte items uit de blauwe header voor een schone heropbouw
    const existingPinned = navContainer.querySelectorAll(`[${PINNED_ATTR}="1"]`);
    for (const el of existingPinned) el.remove();

    const effectivePinned = pinNavbarEnabled && Array.isArray(pinnedTools) ? pinnedTools : [];
    const pinnedSet = new Set(effectivePinned.map((t) => (t || '').trim().toLowerCase()));

    // Herstel eerst alle dropdown-items en groepen zodat we de beschikbare breedte zuiver meten
    const restoreAllDropdownItems = (groupEl, items) => {
      if (!groupEl) return;
      groupEl.style.removeProperty('display');
      for (const item of items) {
        if (item.sourceEl) {
          item.sourceEl.style.removeProperty('display');
          item.sourceEl.removeAttribute('data-ufora-plus-hidden-in-menu');
        }
      }
    };
    restoreAllDropdownItems(uforaGroup, uforaItems);
    restoreAllDropdownItems(otherGroup, otherItems);

    if (pinnedSet.size === 0) {
      applyActiveHighlight(navContainer, uforaGroup, otherGroup, uforaItems, otherItems);
      return;
    }

    // Bouw opzoekmap voor alle beschikbare tools op deze cursuspagina
    const availableByName = new Map();
    for (const item of [...uforaItems, ...otherItems]) {
      const key = item.text.toLowerCase();
      if (!availableByName.has(key)) {
        availableByName.set(key, item);
      }
    }

    // Zoek een bestaand gewoon navbar-link-item (bv. Inhoud / Agenda / Groepen) als visueel sjabloon
    let templateItem = null;
    for (const child of Array.from(navContainer.children)) {
      if (child.getAttribute(PINNED_ATTR) === '1') continue;
      if (child === uforaGroup || child === otherGroup) continue;
      const a = child.querySelector('a.d2l-navigation-s-link, a[href]');
      const hasDropdown = Boolean(child.querySelector('d2l-dropdown, d2l-menu'));
      if (a && !hasDropdown) {
        templateItem = child;
        break;
      }
    }

    // Bepaal de exacte rechtergrens van de blauwe header zodat niets buiten de pagina kan lopen
    const headerEl = document.querySelector('header') || navContainer.parentElement || document.body;
    const headerRect = headerEl.getBoundingClientRect();
    const navRect = navContainer.getBoundingClientRect();
    const maxRight =
      Math.min(
        headerRect.right || document.documentElement.clientWidth,
        navRect.right || document.documentElement.clientWidth,
        document.documentElement.clientWidth
      ) - 16;

    const isOverflowing = () => {
      if (navContainer.scrollWidth > navContainer.clientWidth + 2) return true;
      for (const child of Array.from(navContainer.children)) {
        if (window.getComputedStyle(child).display === 'none') continue;
        const r = child.getBoundingClientRect();
        if (r.width > 0 && r.right > maxRight) return true;
      }
      return false;
    };

    // Pin items één voor één zolang ze netjes binnen de blauwe balk passen.
    // Items die niet meer passen blijven gewoon netjes in hun uitklapmenu staan!
    const actuallyPinnedKeys = new Set();

    const applyDropdownVisibility = () => {
      const syncGroup = (groupEl, items) => {
        if (!groupEl) return;
        let visibleCount = 0;
        for (const item of items) {
          const isPinned = actuallyPinnedKeys.has(item.text.toLowerCase());
          if (item.sourceEl) {
            if (isPinned) {
              item.sourceEl.style.setProperty('display', 'none', 'important');
              item.sourceEl.setAttribute('data-ufora-plus-hidden-in-menu', '1');
            } else {
              item.sourceEl.style.removeProperty('display');
              item.sourceEl.removeAttribute('data-ufora-plus-hidden-in-menu');
              visibleCount++;
            }
          }
        }
        if (items.length > 0 && visibleCount === 0) {
          groupEl.style.setProperty('display', 'none', 'important');
        } else {
          groupEl.style.removeProperty('display');
        }
      };
      syncGroup(uforaGroup, uforaItems);
      syncGroup(otherGroup, otherItems);
    };

    for (const pinnedName of effectivePinned) {
      const key = (pinnedName || '').trim().toLowerCase();
      const match = availableByName.get(key);
      if (!match) continue;

      const el = buildPinnedNavItem(match, templateItem);
      navContainer.insertBefore(el, anchorGroup);
      actuallyPinnedKeys.add(key);
      applyDropdownVisibility();

      if (isOverflowing()) {
        // Past niet meer binnen de blauwe balk -> verwijder terug en laat in uitklapmenu staan
        el.remove();
        actuallyPinnedKeys.delete(key);
        applyDropdownVisibility();
        break;
      }
    }

    applyActiveHighlight(navContainer, uforaGroup, otherGroup, uforaItems, otherItems);
  }

  function scheduleRender() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(renderPinnedItems, 250);
  }

  function init() {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['pinnedNavbarTools', 'discoveredTools', 'settings'], (data) => {
        if (chrome.runtime.lastError) return;
        pinnedTools = Array.isArray(data.pinnedNavbarTools) ? data.pinnedNavbarTools : [];
        cachedDiscovered = data.discoveredTools || { uforaTools: [], otherTools: [] };
        pinNavbarEnabled = data.settings?.pinNavbarEnabled !== false;
        highlightActiveNav = data.settings?.highlightActiveNav !== false;

        renderPinnedItems();
        window.addEventListener('resize', scheduleRender);

        // Brightspace bouwt de navigatiebalk soms asynchroon op; observeer kortstondig
        const header = document.querySelector('header') || document.body;
        if (header && typeof MutationObserver !== 'undefined') {
          const observer = new MutationObserver(scheduleRender);
          observer.observe(header, { childList: true, subtree: true });
          setTimeout(() => observer.disconnect(), 8000);
        }
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        let shouldRerender = false;
        if (changes.pinnedNavbarTools) {
          pinnedTools = Array.isArray(changes.pinnedNavbarTools.newValue)
            ? changes.pinnedNavbarTools.newValue
            : [];
          shouldRerender = true;
        }
        if (changes.settings?.newValue) {
          pinNavbarEnabled = changes.settings.newValue.pinNavbarEnabled !== false;
          highlightActiveNav = changes.settings.newValue.highlightActiveNav !== false;
          shouldRerender = true;
        }
        if (shouldRerender) {
          renderPinnedItems();
        }
      });
    } catch {
      // Negeer
    }
  }

  init();
})();
