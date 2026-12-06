(() => {
  'use strict';

  const THEME_STYLE_ID = 'ufora-plus-theme-style';
  const DEFAULT_ACCENT = '#1e64c8';

  let currentTheme = 'light';
  let currentAccent = DEFAULT_ACCENT;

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

  function lightenHex(hex, amount = 0.25) {
    const { r, g, b } = hexToRgb(hex);
    const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${toHex(r + (255 - r) * amount)}${toHex(g + (255 - g) * amount)}${toHex(b + (255 - b) * amount)}`;
  }

  function resolveDarkMode(themePref) {
    if (themePref === 'dark') return true;
    if (themePref === 'system') {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }

  function applyThemeStyles() {
    const isDark = resolveDarkMode(currentTheme);
    const accent = normalizeHex(currentAccent);
    const accentDark = darkenHex(accent, 0.18);
    const accentLight = lightenHex(accent, 0.28);
    const { r, g, b } = hexToRgb(accent);
    const isCustomAccent = accent !== DEFAULT_ACCENT;

    document.documentElement.setAttribute('data-ufora-plus-theme', isDark ? 'dark' : 'light');
    document.documentElement.style.setProperty('--ufora-plus-accent', accent);
    document.documentElement.style.setProperty('--ufora-plus-accent-hover', accentDark);
    document.documentElement.style.setProperty('--ufora-plus-accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);

    let style = document.getElementById(THEME_STYLE_ID);
    if (!isDark && !isCustomAccent) {
      if (style) style.remove();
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
        /* Aangepaste accentkleur op blauwe Ufora-header, footer, links en knoppen */
        header d2l-navigation-main-footer,
        header .d2l-navigation-s-main-wrapper,
        header .d2l-navigation-s-main,
        header .d2l-navigation-s-header-color-band,
        .d2l-navigation-s-main-wrapper,
        #ufora-plus-blue-footer {
          background-color: ${accent} !important;
          background: ${accent} !important;
        }

        header d2l-navigation-band,
        .d2l-navigation-s-band {
          background-color: ${accent} !important;
          border-top-color: ${accent} !important;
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
        #ufora-plus-home-ander-menu a:hover,
        #ufora-plus-course-ander-menu a:hover {
          color: ${isDark ? accentLight : accent} !important;
        }

        button.d2l-button[primary],
        d2l-button[primary] {
          background-color: ${accent} !important;
          border-color: ${accent} !important;
        }
      `;
    }

    if (isDark) {
      css += `
        /* Donkere modus op heel Ufora */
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

        html,
        body,
        .d2l-page-main,
        .d2l-page-main-padding,
        .d2l-homepage,
        .d2l-min-width,
        .d2l-max-width,
        .d2l-body-main {
          background-color: #0f141e !important;
          color: #e2e8f0 !important;
        }

        /* Bovenste witte Ufora-headerbalk donker maken */
        header,
        header d2l-navigation-main-header,
        header .d2l-navigation-s-header,
        header .d2l-navigation-s-header-wrapper,
        .d2l-navigation-s-header,
        .d2l-navigation-s-header-logo-area {
          background-color: #161d2b !important;
          color: #e2e8f0 !important;
          border-color: #26334a !important;
        }

        header .d2l-navigation-s-title-container,
        header .d2l-navigation-s-title-container a,
        header .d2l-navigation-s-personal-menu-text,
        header d2l-navigation-button-icon,
        header d2l-icon {
          color: #e2e8f0 !important;
        }

        /* Kaarten, widgets, tegels, tabellen en formulieren */
        .d2l-widget,
        .d2l-tile,
        .d2l-box,
        .d2l-card,
        .d2l-datalist-item,
        .d2l-collapsepane-content,
        .d2l-collapsepane-header,
        .d2l-dropdown-content-width,
        d2l-dropdown-content,
        d2l-menu,
        .d2l-table,
        .d2l-grid {
          background-color: #161d2b !important;
          color: #e2e8f0 !important;
          border-color: #26334a !important;
        }

        .d2l-widget-header,
        .d2l-heading,
        h1, h2, h3, h4, h5, h6,
        .d2l-page-main p,
        .d2l-page-main span,
        .d2l-page-main li,
        .d2l-page-main td,
        .d2l-page-main th,
        .d2l-page-main label {
          color: #e2e8f0;
        }

        .d2l-page-main a:not(.up-nav-link):not(.up-ft-social) {
          color: ${accentLight} !important;
        }

        input, textarea, select {
          background-color: #1e293b !important;
          color: #f1f5f9 !important;
          border-color: #334155 !important;
        }

        /* Ufora+ eigen dropdowns & vakswitcher in donkere modus */
        #ufora-plus-course-switcher,
        #ufora-plus-home-ander-menu,
        #ufora-plus-course-ander-menu {
          background: #161d2b !important;
          border-color: #2c3a52 !important;
          color: #e2e8f0 !important;
        }

        #ufora-plus-course-switcher .up-sw-home {
          background: #1b2436 !important;
          border-bottom-color: #2c3a52 !important;
          color: #f1f5f9 !important;
        }

        #ufora-plus-course-switcher .up-sw-item,
        #ufora-plus-home-ander-menu a,
        #ufora-plus-course-ander-menu a {
          color: #e2e8f0 !important;
        }

        #ufora-plus-course-switcher .up-sw-item:hover,
        #ufora-plus-home-ander-menu a:hover,
        #ufora-plus-course-ander-menu a:hover {
          background: #223047 !important;
        }

        #ufora-plus-course-switcher .up-sw-item.is-current,
        #ufora-plus-course-switcher .up-sw-home.is-current {
          background: rgba(${r}, ${g}, ${b}, 0.24) !important;
          color: ${accentLight} !important;
        }

        /* Zorg dat het UGent-logo goed leesbaar blijft op donkere header */
        header .d2l-navigation-s-logo-wrapper img,
        header d2l-navigation-link-image img {
          filter: brightness(0) invert(1) !important;
        }
      `;
    }

    style.textContent = css;
  }

  function init() {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['settings'], (data) => {
        if (chrome.runtime.lastError) return;
        currentTheme = data.settings?.theme || 'light';
        currentAccent = normalizeHex(data.settings?.accentColor || DEFAULT_ACCENT);
        applyThemeStyles();
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes.settings?.newValue) return;
        currentTheme = changes.settings.newValue.theme || 'light';
        currentAccent = normalizeHex(changes.settings.newValue.accentColor || DEFAULT_ACCENT);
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
