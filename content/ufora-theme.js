(() => {
  'use strict';

  const THEME_STYLE_ID = 'ufora-plus-theme-style';
  const SHADOW_STYLE_ATTR = 'data-ufora-plus-shadow-theme';
  const LS_THEME_KEY = 'ufora_plus_theme_cache';
  const DARK_BG_ATTR = 'data-ufora-plus-dark-bg';
  const DARK_FG_ATTR = 'data-ufora-plus-dark-fg';
  const DARK_BD_ATTR = 'data-ufora-plus-dark-bd';
  const DARK_IMG_ATTR = 'data-ufora-plus-dark-img';
  const DARK_IFR_ATTR = 'data-ufora-plus-dark-ifr';
  const ACCENT_BG_ATTR = 'data-ufora-plus-accent-bg';
  const DEFAULT_ACCENT = '#1e64c8';

  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'LINK',
    'META',
    'NOSCRIPT',
    'TEMPLATE',
    'SVG',
    'PATH',
    'CIRCLE',
    'RECT',
    'LINE',
    'POLYLINE',
    'POLYGON',
    'VIDEO',
    'AUDIO',
    'CANVAS',
    'PICTURE',
    'SOURCE',
  ]);

  let currentTheme = 'light';
  let currentAccent = DEFAULT_ACCENT;
  let shadowScanTimer = null;

  // Lees thema & accentkleur SYNCHROON uit localStorage op t=0ms (voorkomt elke witte flits!)
  try {
    const cached = JSON.parse(localStorage.getItem(LS_THEME_KEY) || 'null');
    if (cached && typeof cached === 'object') {
      if (cached.theme) currentTheme = cached.theme;
      if (cached.accentColor) currentAccent = cached.accentColor;
    }
  } catch {
    // Negeer
  }

  function saveLocalThemeCache(theme, accentColor) {
    try {
      localStorage.setItem(LS_THEME_KEY, JSON.stringify({ theme, accentColor }));
    } catch {
      // Negeer
    }
  }

  function normalizeHex(hex) {
    if (typeof hex !== 'string') return DEFAULT_ACCENT;
    const clean = hex.trim();
    return /^#[0-9a-f]{6}$/i.test(clean) ? clean.toLowerCase() : DEFAULT_ACCENT;
  }

  function hexToRgb(hex) {
    const h = normalizeHex(hex).slice(1);
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
    };
  }

  function darkenHex(hex, amount = 0.16) {
    const { r, g, b } = hexToRgb(hex);
    const f = Math.max(0, 1 - amount);
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${toHex(r * f)}${toHex(g * f)}${toHex(b * f)}`;
  }

  function lightenHex(hex, amount = 0.28) {
    const { r, g, b } = hexToRgb(hex);
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${toHex(r + (255 - r) * amount)}${toHex(g + (255 - g) * amount)}${toHex(b + (255 - b) * amount)}`;
  }

  function parseRgba(colorStr) {
    if (!colorStr || colorStr === 'transparent' || colorStr === 'none') return null;
    const m = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(colorStr);
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4]),
    };
  }

  function isUgentBlue(rgb) {
    if (!rgb || rgb.a < 0.5) return false;
    return rgb.b >= 130 && rgb.b > rgb.r + 35 && rgb.b > rgb.g + 15;
  }

  function isLightColor(rgb) {
    if (!rgb || rgb.a < 0.5) return false;
    return rgb.r >= 215 && rgb.g >= 215 && rgb.b >= 215;
  }

  function isDarkText(rgb) {
    if (!rgb || rgb.a < 0.4) return false;
    return rgb.r <= 105 && rgb.g <= 105 && rgb.b <= 105;
  }

  function resolveDarkMode(themePref) {
    if (themePref === 'dark') return true;
    if (themePref === 'system') {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }

  function getContentHostCss(isDark, isCustomAccent, accent, accentLight, rgb) {
    const { r, g, b } = rgb;
    let css = '';
    if (isCustomAccent) {
      css += `
        .tree-row.active,
        .thread-link:hover,
        .topic-dl-btn,
        .zip-dl-btn,
        .exp-crumb,
        .exp-btn,
        .exp-link:hover {
          color: ${isDark ? accentLight : accent} !important;
        }
        .tree-row.active,
        .thread-node.flash > .thread-header {
          background: rgba(${r}, ${g}, ${b}, ${isDark ? 0.22 : 0.14}) !important;
        }
        .search-input:focus {
          border-color: ${accent} !important;
        }
      `;
    }
    if (!isDark) return css;

    css += `
      :host,
      .layout,
      .content-pane {
        background: #0f141e !important;
        color: #e2e8f0 !important;
      }
      .sidebar {
        background: #131a27 !important;
        border-right-color: #26334a !important;
      }
      .sidebar-controls {
        border-bottom-color: #26334a !important;
      }
      .search-input {
        background: #1e293b !important;
        color: #f1f5f9 !important;
        border-color: #334155 !important;
      }
      .search-input::placeholder {
        color: #94a3b8 !important;
      }
      .side-btn,
      .exp-btn,
      .topic-dl-btn,
      .zip-dl-btn {
        background: #1b2436 !important;
        border-color: #2c3a52 !important;
        color: #e2e8f0 !important;
      }
      .side-btn:hover:not(:disabled),
      .exp-btn:hover,
      .topic-dl-btn:hover,
      .zip-dl-btn:hover {
        background: #223047 !important;
        border-color: ${accentLight} !important;
        color: ${accentLight} !important;
      }
      .sidebar-title,
      .thread-count,
      .exp-type,
      .exp-crumb-sep,
      .exp-empty,
      .status-box {
        color: #94a3b8 !important;
      }
      .tree-children,
      .thread-rail::before {
        border-color: #2a3952 !important;
        background-color: #2a3952 !important;
      }
      .tree-children {
        background-color: transparent !important;
      }
      .tree-row {
        color: #cbd5e1 !important;
      }
      .tree-row:hover {
        background: #1e293b !important;
        color: #f8fafc !important;
      }
      .tree-row.active {
        background: rgba(${r}, ${g}, ${b}, 0.24) !important;
        color: ${accentLight} !important;
      }
      .chev {
        color: #94a3b8 !important;
      }
      .chev:hover {
        background: #223047 !important;
        color: #f8fafc !important;
      }
      .thread-header:hover {
        background: #161d2b !important;
      }
      .thread-toggle {
        background: #1b2436 !important;
        border-color: #334155 !important;
        color: #cbd5e1 !important;
      }
      .thread-title,
      .thread-link,
      .exp-crumb.current,
      .exp-name,
      .exp-link {
        color: #f1f5f9 !important;
      }
      .thread-topic:hover {
        background: #161d2b !important;
      }
      .exp-breadcrumb {
        background: #161d2b !important;
        border-color: #26334a !important;
      }
      .exp-table {
        background: #161d2b !important;
        border-color: #26334a !important;
      }
      .exp-table th {
        background: #131a27 !important;
        color: #94a3b8 !important;
        border-bottom-color: #26334a !important;
      }
      .exp-table td {
        border-bottom-color: #1f2a3d !important;
        color: #e2e8f0 !important;
      }
      .exp-row:hover td {
        background: #1c2638 !important;
      }
    `;
    return css;
  }

  function clearElementOverrides(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll(`[${DARK_BG_ATTR}]`).forEach((el) => {
      el.style.removeProperty('background-color');
      el.removeAttribute(DARK_BG_ATTR);
    });
    root.querySelectorAll(`[${DARK_FG_ATTR}]`).forEach((el) => {
      el.style.removeProperty('color');
      el.removeAttribute(DARK_FG_ATTR);
    });
    root.querySelectorAll(`[${DARK_BD_ATTR}]`).forEach((el) => {
      el.style.removeProperty('border-color');
      el.removeAttribute(DARK_BD_ATTR);
    });
    root.querySelectorAll(`[${DARK_IMG_ATTR}]`).forEach((el) => {
      el.style.removeProperty('filter');
      el.removeAttribute(DARK_IMG_ATTR);
    });
    root.querySelectorAll(`[${DARK_IFR_ATTR}]`).forEach((el) => {
      el.style.removeProperty('filter');
      el.style.removeProperty('background-color');
      el.removeAttribute(DARK_IFR_ATTR);
    });
    root.querySelectorAll(`[${ACCENT_BG_ATTR}]`).forEach((el) => {
      el.style.removeProperty('background-color');
      el.style.removeProperty('background');
      el.removeAttribute(ACCENT_BG_ATTR);
    });
    root.querySelectorAll(`style[${SHADOW_STYLE_ATTR}="1"]`).forEach((st) => st.remove());
  }

  function sweepTree(root, isDark, isCustomAccent, accent, accentLight, rgb, inHeader = false) {
    if (!root || !root.querySelectorAll) return;

    const all = root.querySelectorAll('*');
    for (const el of all) {
      if (SKIP_TAGS.has(el.tagName)) continue;

      // Sla onze eigen blauwe footer over (die gebruikt al var(--ufora-plus-accent))
      if (el.id === 'ufora-plus-blue-footer') continue;

      const isNowInHeader = inHeader || el.tagName === 'HEADER';

      // Specifieke theming voor onze eigen Inhoud-weergave Shadow DOM (#ufora-plus-content-host)
      if (el.id === 'ufora-plus-content-host' && el.shadowRoot) {
        const sr = el.shadowRoot;
        const css = getContentHostCss(isDark, isCustomAccent, accent, accentLight, rgb);
        let st = sr.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`);
        if (!css) {
          if (st) st.remove();
        } else {
          if (!st) {
            st = document.createElement('style');
            st.setAttribute(SHADOW_STYLE_ATTR, '1');
            sr.appendChild(st);
          }
          if (st.textContent !== css) st.textContent = css;
        }
        continue;
      }

      // UGent-logo in donkere header wit maken
      if (el.tagName === 'IMG') {
        if (isDark && isNowInHeader) {
          const src = (el.getAttribute('src') || '').toLowerCase();
          const alt = (el.getAttribute('alt') || '').toLowerCase();
          const inLogo =
            /logo|ugent|universiteit/.test(src) ||
            /logo|ugent|universiteit/.test(alt) ||
            el.closest?.('d2l-navigation-link-image, .d2l-navigation-s-logo-wrapper');
          if (inLogo) {
            el.style.setProperty('filter', 'brightness(0) invert(1)', 'important');
            el.setAttribute(DARK_IMG_ATTR, '1');
          }
        } else if (!isDark && el.getAttribute(DARK_IMG_ATTR) === '1') {
          el.style.removeProperty('filter');
          el.removeAttribute(DARK_IMG_ATTR);
        }
        continue;
      }

      // Iframes (zowel same-origin als cross-origin zoals "Cursus van academiejaar 2026-27")
      if (el.tagName === 'IFRAME') {
        const src = (el.src || '').toLowerCase();
        if (src.startsWith('chrome-extension://')) continue;
        const isVideo = /youtube|youtu\.be|vimeo|panopto|kaltura|mediasite|opencast|stream/.test(src);
        if (isVideo) continue;

        let styledSameOrigin = false;
        try {
          const doc = el.contentDocument;
          if (doc?.head && doc?.body) {
            let ist = doc.head.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`);
            if (!isDark) {
              if (ist) ist.remove();
            } else {
              const icss = `
                html, body, body * {
                  background-color: #161d2b !important;
                  color: #e2e8f0 !important;
                  border-color: #26334a !important;
                }
                a { color: ${accentLight} !important; }
                img, video, svg { background-color: transparent !important; }
              `;
              if (!ist) {
                ist = doc.createElement('style');
                ist.setAttribute(SHADOW_STYLE_ATTR, '1');
                doc.head.appendChild(ist);
              }
              if (ist.textContent !== icss) ist.textContent = icss;
            }
            styledSameOrigin = true;
          }
        } catch {
          // Cross-origin iframe
        }

        if (!styledSameOrigin) {
          if (isDark) {
            el.style.setProperty('filter', 'invert(0.92) hue-rotate(180deg)', 'important');
            el.style.setProperty('background-color', '#161d2b', 'important');
            el.setAttribute(DARK_IFR_ATTR, '1');
          } else if (el.getAttribute(DARK_IFR_ATTR) === '1') {
            el.style.removeProperty('filter');
            el.style.removeProperty('background-color');
            el.removeAttribute(DARK_IFR_ATTR);
          }
        }
        continue;
      }

      // Inspecteer berekende kleuren (werkt voor ELK Brightspace-element, ongeacht klassenaam!)
      const cs = window.getComputedStyle(el);
      const bg = parseRgba(cs.backgroundColor);
      const rect = isCustomAccent ? el.getBoundingClientRect() : null;
      const isInTopBarZone = isNowInHeader || (rect && rect.height > 0 && rect.top < 170 && rect.bottom <= 220);

      // 1. Aangepaste accentkleur op ALLE UGent-blauwe balken bovenaan (ook buiten <header> of met gradient!)
      if (isCustomAccent && isInTopBarZone) {
        const bgImg = cs.backgroundImage || '';
        const hasBlueGradient = /gradient\(/i.test(bgImg) && /rgb\(\s*[0-8]?\d\s*,\s*(?:[6-9]\d|1[0-4]\d)\s*,\s*(?:1[4-9]\d|2\d\d)/i.test(bgImg);
        if (isUgentBlue(bg) || hasBlueGradient || el.getAttribute(ACCENT_BG_ATTR) === '1') {
          el.style.setProperty('background-color', accent, 'important');
          el.style.setProperty('background', accent, 'important');
          el.style.setProperty('background-image', 'none', 'important');
          el.setAttribute(ACCENT_BG_ATTR, '1');
        }
      } else if (!isCustomAccent && el.getAttribute(ACCENT_BG_ATTR) === '1') {
        el.style.removeProperty('background-color');
        el.style.removeProperty('background');
        el.style.removeProperty('background-image');
        el.removeAttribute(ACCENT_BG_ATTR);
      }

      // 2. Universele Dark Mode: alles wat wit/lichtgrijs is wordt donker, zwarte tekst wordt wit
      if (isDark) {
        if (isLightColor(bg) && el.getAttribute(ACCENT_BG_ATTR) !== '1') {
          const isCardLike =
            el.tagName === 'D2L-CARD' ||
            el.classList?.contains('d2l-card-container') ||
            el.classList?.contains('d2l-card-content') ||
            el.classList?.contains('d2l-card-footer') ||
            el.tagName === 'INPUT' ||
            el.tagName === 'SELECT' ||
            el.tagName === 'TEXTAREA';
          el.style.setProperty('background-color', isCardLike ? '#1b2436' : '#161d2b', 'important');
          el.setAttribute(DARK_BG_ATTR, '1');
        }

        const fg = parseRgba(cs.color);
        if (isDarkText(fg) && el.getAttribute(ACCENT_BG_ATTR) !== '1') {
          el.style.setProperty('color', '#e2e8f0', 'important');
          el.setAttribute(DARK_FG_ATTR, '1');
        }

        const bd = parseRgba(cs.borderTopColor);
        if (isLightColor(bd)) {
          el.style.setProperty('border-color', '#26334a', 'important');
          el.setAttribute(DARK_BD_ATTR, '1');
        }
      }

      // 3. Daal recursief af in ELKE open Shadow DOM (header, kaarten, tabs, knoppen, ...)
      if (el.shadowRoot) {
        const sr = el.shadowRoot;
        // Injecteer ook :host kleur-stijl voor Shadow DOM hosts met witte of blauwe achtergrond
        let st = sr.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`);
        let hostCss = '';
        if (isCustomAccent && isNowInHeader) {
          if (el.tagName.toLowerCase() === 'd2l-navigation-main-footer') {
            hostCss += `:host, :host > *, .d2l-navigation-centerer, .d2l-navigation-gutters { background-color: ${accent} !important; background: ${accent} !important; }`;
          }
          if (el.tagName.toLowerCase() === 'd2l-navigation-band') {
            hostCss += `:host, :host > * { background-color: ${accent} !important; border-color: ${accent} !important; }`;
          }
        }
        if (isDark) {
          const tag = el.tagName.toLowerCase();
          if (tag === 'd2l-navigation-main-header' || tag === 'd2l-navigation') {
            hostCss += `:host, :host > *, .d2l-navigation-centerer, .d2l-navigation-gutters { background-color: #161d2b !important; color: #e2e8f0 !important; }`;
          }
          if (tag === 'd2l-navigation-link-image') {
            hostCss += `img { filter: brightness(0) invert(1) !important; }`;
          }
          if (tag === 'd2l-card' || tag === 'd2l-enrollment-card') {
            hostCss += `:host, .d2l-card-container, .d2l-card-content, .d2l-card-footer { background-color: #1b2436 !important; border-color: #2a3952 !important; color: #f1f5f9 !important; }`;
          }
          if (tag.startsWith('d2l-navigation-button') || tag.startsWith('d2l-navigation-link')) {
            hostCss += `:host, button, a, d2l-icon { color: #e2e8f0 !important; }`;
          }
        }

        if (!hostCss) {
          if (st) st.remove();
        } else {
          if (!st) {
            st = document.createElement('style');
            st.setAttribute(SHADOW_STYLE_ATTR, '1');
            sr.appendChild(st);
          }
          if (st.textContent !== hostCss) st.textContent = hostCss;
        }

        if (!isDark && !isCustomAccent) {
          clearElementOverrides(sr);
        } else {
          sweepTree(sr, isDark, isCustomAccent, accent, accentLight, rgb, isNowInHeader);
        }
      }
    }
  }

  function applyThemeStyles() {
    const isDark = resolveDarkMode(currentTheme);
    const accent = normalizeHex(currentAccent);
    const accentDark = darkenHex(accent, 0.18);
    const accentLight = lightenHex(accent, 0.28);
    const rgb = hexToRgb(accent);
    const { r, g, b } = rgb;
    const isCustomAccent = accent !== DEFAULT_ACCENT;

    document.documentElement.setAttribute('data-ufora-plus-theme', isDark ? 'dark' : 'light');
    document.documentElement.style.setProperty('--ufora-plus-accent', accent);
    document.documentElement.style.setProperty('--ufora-plus-accent-hover', accentDark);
    document.documentElement.style.setProperty('--ufora-plus-accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);

    let style = document.getElementById(THEME_STYLE_ID);
    if (!isDark && !isCustomAccent) {
      if (style) style.remove();
      clearElementOverrides(document);
      sweepTree(document, false, false, accent, accentLight, rgb, false);
      return;
    }

    if (!style) {
      style = document.createElement('style');
      style.id = THEME_STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }

    let css = `
      :root {
        --ufora-plus-accent: ${accent};
        --ufora-plus-accent-hover: ${accentDark};
        --ufora-plus-accent-soft: rgba(${r}, ${g}, ${b}, 0.14);
        --d2l-color-celestine: ${isDark ? accentLight : accent} !important;
        --d2l-color-celestine-minus-1: ${accentDark} !important;
        --d2l-color-celestine-plus-1: ${accentLight} !important;
        --d2l-color-celestine-plus-2: rgba(${r}, ${g}, ${b}, 0.14) !important;
        --d2l-branding-primary-color: ${accent} !important;
      }
    `;

    if (isCustomAccent) {
      css += `
        d2l-navigation-main-footer,
        header d2l-navigation-main-footer,
        .d2l-navigation-s-main,
        .d2l-navigation-s-main-bg,
        .d2l-navigation-s-main-wrapper,
        .d2l-navigation-s-header-color-band,
        .d2l-navigation-s-band,
        d2l-navigation-band,
        #ufora-plus-blue-footer {
          background-color: ${accent} !important;
          background: ${accent} !important;
          background-image: none !important;
        }
        #ufora-plus-blue-footer .up-ft-social {
          color: ${accent} !important;
        }
        a.d2l-link,
        .d2l-link,
        .d2l-link:visited,
        .d2l-page-main a:not(.up-nav-link):not(.up-ft-social):not([class*="button"]),
        #ufora-plus-course-switcher .up-sw-home.is-current,
        #ufora-plus-course-switcher .up-sw-item.is-current,
        #ufora-plus-course-switcher .up-sw-item:hover,
        #ufora-plus-course-ander-menu a:hover {
          color: ${isDark ? accentLight : accent} !important;
        }
      `;
    }

    if (isDark) {
      css += `
        :root {
          color-scheme: dark;
          --d2l-color-ferrite: #e2e8f0 !important;
          --d2l-color-tungsten: #cbd5e1 !important;
          --d2l-color-galena: #94a3b8 !important;
          --d2l-color-mica: #26334a !important;
          --d2l-color-gypsum: #223047 !important;
          --d2l-color-sylvite: #1a2334 !important;
          --d2l-color-regolith: #0f141e !important;
          --d2l-color-white: #161d2b !important;
        }
        html, body, .d2l-page-main, .d2l-page-main-padding, .d2l-homepage {
          background-color: #0f141e !important;
          color: #e2e8f0 !important;
        }
        header, header d2l-navigation-main-header, .d2l-navigation-s-header {
          background-color: #161d2b !important;
          color: #e2e8f0 !important;
        }
        .d2l-widget, .d2l-tile, .d2l-box, .d2l-card {
          background-color: #161d2b !important;
          color: #e2e8f0 !important;
          border-color: #26334a !important;
        }
        #ufora-plus-course-switcher, #ufora-plus-course-ander-menu {
          background: #161d2b !important;
          border-color: #2c3a52 !important;
          color: #e2e8f0 !important;
        }
        #ufora-plus-course-switcher .up-sw-home {
          background: #1b2436 !important;
          border-bottom-color: #2c3a52 !important;
          color: #f1f5f9 !important;
        }
        #ufora-plus-course-switcher .up-sw-item, #ufora-plus-course-ander-menu a {
          color: #e2e8f0 !important;
        }
        #ufora-plus-course-switcher .up-sw-item:hover, #ufora-plus-course-ander-menu a:hover {
          background: #223047 !important;
        }
      `;
    }

    style.textContent = css;
    if (document.body) {
      sweepTree(document, isDark, isCustomAccent, accent, accentLight, rgb, false);
    }
  }

  function runSweepNow() {
    const isDark = resolveDarkMode(currentTheme);
    const accent = normalizeHex(currentAccent);
    const isCustomAccent = accent !== DEFAULT_ACCENT;
    if (!isDark && !isCustomAccent) return;
    if (document.body) {
      sweepTree(document, isDark, isCustomAccent, accent, lightenHex(accent, 0.28), hexToRgb(accent), false);
    }
  }

  function scheduleSweep() {
    if (shadowScanTimer) clearTimeout(shadowScanTimer);
    shadowScanTimer = setTimeout(runSweepNow, 50);
  }

  // Pas direct synchroon toe bij document_start (0ms — voorkomt witte flits!)
  applyThemeStyles();

  function init() {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['settings'], (data) => {
        if (chrome.runtime.lastError) return;
        currentTheme = data.settings?.theme || 'light';
        currentAccent = normalizeHex(data.settings?.accentColor || DEFAULT_ACCENT);
        saveLocalThemeCache(currentTheme, currentAccent);
        applyThemeStyles();

        const startObserving = () => {
          runSweepNow();
          setTimeout(runSweepNow, 300);
          setTimeout(runSweepNow, 1000);
          setTimeout(runSweepNow, 2500);
          if (document.body && typeof MutationObserver !== 'undefined') {
            const obs = new MutationObserver(scheduleSweep);
            obs.observe(document.body, { childList: true, subtree: true });
            setTimeout(() => obs.disconnect(), 15000);
          }
        };

        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', startObserving, { once: true });
        } else {
          startObserving();
        }
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes.settings?.newValue) return;
        currentTheme = changes.settings.newValue.theme || 'light';
        currentAccent = normalizeHex(changes.settings.newValue.accentColor || DEFAULT_ACCENT);
        saveLocalThemeCache(currentTheme, currentAccent);
        applyThemeStyles();
      });

      if (window.matchMedia) {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
          if (currentTheme === 'system') applyThemeStyles();
        });
      }
    } catch {
      // Negeer
    }
  }

  init();
})();
