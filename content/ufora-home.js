(() => {
  'use strict';

  const BLUE_FOOTER_ID = 'ufora-plus-blue-footer';
  const STYLE_HOME_ID = 'ufora-plus-home-style';
  const STYLE_DROPDOWNS_ID = 'ufora-plus-home-dropdowns-style';
  const STYLE_FOOTER_ID = 'ufora-plus-home-footer-style';
  const SESSION_TAB_KEY = 'ufora_plus_home_active_tab';

  const FALLBACK_QUICK_LINKS = [
    { text: 'Wegwijs voor studenten', href: 'https://www.ugent.be/student/nl', target: '_blank' },
    { text: 'Onderwijstools en lesopnames', href: 'https://www.ugent.be/student/nl/administratie/ufora', target: '_blank' },
    { text: 'Ufora info', href: 'https://www.ugent.be/student/nl/administratie/ufora', target: '_blank' },
    { text: 'Inschrijven in cursus', href: '/d2l/le/discovery/view/home', target: '' },
    { text: 'Uitschrijven uit cursus', href: '/d2l/le/discovery/view/home', target: '' },
    { text: 'Archief Ufora-aankondigingen', href: '/d2l/lms/news/main.d2l?ou=6606', target: '' },
  ];

  let settings = {
    homeSplitTabs: true,
    homeDefaultTab: 'courses',
    homeFixFooter: true,
  };

  let activeTab = null;
  let syncTimer = null;

  function applyHashToTab() {
    const h = (window.location.hash || '').toLowerCase();
    if (h === '#vakken') {
      activeTab = 'courses';
      try { sessionStorage.setItem(SESSION_TAB_KEY, 'courses'); } catch {}
    } else if (h === '#aankondigingen') {
      activeTab = 'announcements';
      try { sessionStorage.setItem(SESSION_TAB_KEY, 'announcements'); } catch {}
    } else if (h === '#default') {
      activeTab = null;
      try { sessionStorage.removeItem(SESSION_TAB_KEY); } catch {}
    } else if (!activeTab) {
      try {
        const saved = sessionStorage.getItem(SESSION_TAB_KEY);
        if (saved === 'courses' || saved === 'announcements') {
          activeTab = saved;
        }
      } catch {
        // Negeer
      }
    }
  }

  applyHashToTab();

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

  function getWidgetHeadingText(widget) {
    const heading =
      widget.querySelector('.d2l-widget-header h2') ||
      widget.querySelector('.d2l-widget-header .d2l-heading') ||
      widget.querySelector('.d2l-widget-header a') ||
      widget.querySelector('.d2l-widget-header') ||
      widget.querySelector('h2');
    return (heading?.textContent || '').replace(/\s+/g, ' ').trim();
  }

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

    const extraFooters = document.querySelectorAll(
      'body > footer, .d2l-page-footer, .d2l-footer, .d2l-homepage-footer, .d2l-powered-by, [class*="powered-by"], [class*="d2l-footer"]'
    );
    for (const el of extraFooters) {
      if (el.id === BLUE_FOOTER_ID) continue;
      if (!footerBlocks.includes(el)) footerBlocks.push(el);
    }

    for (const child of Array.from(document.body.children)) {
      if (child.id === BLUE_FOOTER_ID) continue;
      if (child.tagName === 'HEADER' || child.tagName === 'SCRIPT' || child.tagName === 'STYLE') continue;
      const txt = (child.textContent || '').trim();
      if (txt.length > 0 && txt.length < 140 && /mogelijk\s+gemaakt\s+door|powered\s+by/i.test(txt)) {
        if (!footerBlocks.includes(child)) footerBlocks.push(child);
      }
    }

    return { homepage, coursesWidget, announcementsWidget, linksWidget, linksAnchors, footerBlocks };
  }

  function ensureHomeStyles() {
    if (!document.getElementById(STYLE_HOME_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_HOME_ID;
      style.textContent = `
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
     1. Vakken & Aankondigingen splitsen op de homepagina
     ========================================================================== */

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

    clearWidgetSplit();

    const currentTab = getActiveTab();
    const showWidget = currentTab === 'courses' ? coursesWidget : announcementsWidget;
    const showCol = findColumnWrapper(showWidget, homepage);
    const showRow = showWidget.closest('.homepage-row');

    const allWidgets = homepage.querySelectorAll('.d2l-widget, .d2l-tile');
    for (const w of allWidgets) {
      if (w === showWidget || w.contains(showWidget) || showWidget.contains(w)) continue;
      w.style.setProperty('display', 'none', 'important');
      w.setAttribute('data-ufora-plus-tab-hidden', '1');
    }

    const allCols = homepage.querySelectorAll('[class*="homepage-col-"], [class*="d2l-homepage-col"]');
    for (const col of allCols) {
      if (col === showCol || col.contains(showWidget)) continue;
      col.style.setProperty('display', 'none', 'important');
      col.setAttribute('data-ufora-plus-tab-hidden', '1');
    }

    const allRows = homepage.querySelectorAll('.homepage-row');
    for (const row of allRows) {
      if (row === showRow || row.contains(showWidget)) continue;
      row.style.setProperty('display', 'none', 'important');
      row.setAttribute('data-ufora-plus-tab-hidden', '1');
    }

    if (showCol) {
      showCol.style.removeProperty('display');
      showCol.setAttribute('data-ufora-plus-fullcol', '1');
    }
    if (showRow) {
      showRow.style.removeProperty('display');
    }
    showWidget.style.removeProperty('display');

    window.dispatchEvent(new CustomEvent('ufora-plus:home-tab-changed', { detail: { tab: currentTab } }));
  }

  /* ==========================================================================
     2. Volledige blauwe homepagina-footer (+ Wegwijs-links horizontaal)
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
          background: var(--ufora-plus-accent, #1e64c8) !important;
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
          color: var(--ufora-plus-accent, #1e64c8);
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
    ensureHomeStyles();
    const { homepage, coursesWidget, announcementsWidget, linksWidget, linksAnchors, footerBlocks } =
      findHomepageWidgets();
    applyFooterFix(homepage, linksWidget, linksAnchors, footerBlocks);
    applyWidgetSplit(homepage, coursesWidget, announcementsWidget);
  }

  function scheduleApply() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(applyAll, 220);
  }

  window.addEventListener('ufora-plus:set-home-tab', (ev) => {
    const t = ev.detail?.tab;
    if (t === 'courses' || t === 'announcements') {
      activeTab = t;
      try { sessionStorage.setItem(SESSION_TAB_KEY, t); } catch {}
      applyAll();
    }
  });

  window.addEventListener('hashchange', () => {
    applyHashToTab();
    applyAll();
  });

  function init() {
    if (!isMainHomepage()) return;
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['settings'], (data) => {
        if (chrome.runtime.lastError) return;
        const s = data.settings || {};
        settings = {
          homeSplitTabs: s.homeSplitTabs !== false,
          homeDefaultTab: s.homeDefaultTab === 'announcements' ? 'announcements' : 'courses',
          homeFixFooter: s.homeFixFooter !== false,
        };

        applyAll();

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
          homeDefaultTab: s.homeDefaultTab === 'announcements' ? 'announcements' : 'courses',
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
