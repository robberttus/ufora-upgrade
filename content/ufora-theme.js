(() => {
  'use strict';

  const THEME_STYLE_ID = 'ufora-plus-theme-style';
  const SHADOW_STYLE_ATTR = 'data-ufora-plus-shadow-theme';
  const DEFAULT_ACCENT = '#1e64c8';

  let currentTheme = 'light';
  let currentAccent = DEFAULT_ACCENT;
  let shadowScanTimer = null;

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

  function getShadowCssForHost(tagName, isDark, isCustomAccent, accent, accentLight, rgb) {
    const tag = (tagName || '').toLowerCase();
    let css = '';

    // 1. Volledige accentkleur over de volledige breedte van de blauwe navigatiebalk
    if (isCustomAccent) {
      if (tag === 'd2l-navigation-main-footer') {
        css += `
          :host, .d2l-navigation-main-footer, .d2l-navigation-centerer, .d2l-navigation-gutters {
            background-color: ${accent} !important;
            background: ${accent} !important;
          }
        `;
      }
      if (tag === 'd2l-navigation-band') {
        css += `
          :host, .d2l-navigation-band, div {
            background-color: ${accent} !important;
            border-color: ${accent} !important;
          }
        `;
      }
      if (tag === 'd2l-tab' || tag === 'd2l-tabs' || tag === 'd2l-tab-internal') {
        css += `
          .d2l-tab-selected-indicator {
            background-color: ${accent} !important;
          }
        `;
      }
    }

    if (!isDark) return css;

    // 2. Bovenste witte navigatiebalk volledig donker (van linker- tot rechterrand)
    if (tag === 'd2l-navigation-main-header' || tag === 'd2l-navigation') {
      css += `
        :host, .d2l-navigation-centerer, .d2l-navigation-gutters, .d2l-navigation-header-left, .d2l-navigation-header-right {
          background-color: #161d2b !important;
          color: #e2e8f0 !important;
          border-color: #26334a !important;
        }
      `;
    }

    // 3. UGent-logo wit maken op donkere header
    if (tag === 'd2l-navigation-link-image') {
      css += `
        img {
          filter: brightness(0) invert(1) !important;
        }
      `;
    }

    // 4. Iconen en knoppen in bovenste balk helder leesbaar maken
    if (
      tag === 'd2l-navigation-button-icon' ||
      tag === 'd2l-navigation-button-notification-icon' ||
      tag === 'd2l-navigation-link-icon' ||
      tag === 'd2l-navigation-link-back' ||
      tag === 'd2l-navigation-separator'
    ) {
      css += `
        :host, button, a, d2l-icon, span {
          color: #e2e8f0 !important;
        }
      `;
    }

    // 5. Vak-kaarten (d2l-card / d2l-enrollment-card) op de homepagina donker met heldere witte tekst
    if (tag === 'd2l-card' || tag === 'd2l-enrollment-card' || tag === 'd2l-organization-info') {
      css += `
        :host,
        .d2l-card-container,
        .d2l-card-content,
        .d2l-card-footer,
        .d2l-card-link-container {
          background-color: #1b2436 !important;
          border-color: #2a3952 !important;
          color: #f1f5f9 !important;
        }
        .d2l-card-container:hover {
          border-color: ${accentLight} !important;
        }
        .d2l-card-link-text,
        .d2l-organization-name,
        h3, h4, span, div, p {
          color: #f1f5f9 !important;
        }
        .d2l-organization-code,
        .d2l-body-small {
          color: #94a3b8 !important;
        }
      `;
    }

    // 6. Dropdowns, menu's, tabs, knoppen en HTML-blokken in Shadow DOM
    if (
      tag === 'd2l-dropdown-content' ||
      tag === 'd2l-dropdown-menu' ||
      tag === 'd2l-menu' ||
      tag === 'd2l-menu-item' ||
      tag === 'd2l-menu-item-link' ||
      tag === 'd2l-list' ||
      tag === 'd2l-list-item' ||
      tag === 'd2l-html-block'
    ) {
      css += `
        :host, .d2l-dropdown-content-container, .d2l-dropdown-content-width, .d2l-menu-item-text {
          background-color: #161d2b !important;
          color: #e2e8f0 !important;
          border-color: #26334a !important;
        }
        a {
          color: ${accentLight} !important;
        }
      `;
    }

    if (tag === 'd2l-tab-internal' || tag === 'd2l-tabs') {
      css += `
        :host, .d2l-tab-text {
          color: #e2e8f0 !important;
        }
        .d2l-tabs-scroll-previous-container,
        .d2l-tabs-scroll-next-container {
          background: #161d2b !important;
        }
      `;
    }

    if (tag === 'd2l-my-courses' || tag === 'd2l-my-courses-container' || tag === 'd2l-my-courses-content') {
      css += `
        :host, .d2l-my-courses-container {
          background-color: transparent !important;
          color: #e2e8f0 !important;
        }
        a {
          color: ${accentLight} !important;
        }
      `;
    }

    return css;
  }

  function syncShadowAndIframes(root, isDark, isCustomAccent, accent, accentLight, rgb) {
    if (!root || !root.querySelectorAll) return;
    const all = root.querySelectorAll('*');
    for (const el of all) {
      if (el.shadowRoot) {
        const sr = el.shadowRoot;
        const css = getShadowCssForHost(el.tagName, isDark, isCustomAccent, accent, accentLight, rgb);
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
        // Ga recursief dieper in geneste Shadow DOMs (bv. d2l-my-courses -> d2l-enrollment-card -> d2l-card)
        syncShadowAndIframes(sr, isDark, isCustomAccent, accent, accentLight, rgb);
      }

      if (el.tagName === 'IFRAME') {
        try {
          const doc = el.contentDocument;
          if (!doc?.head || !doc?.body) continue;
          // Sla ons eigen schedule.html iframe over (die heeft zijn eigen thema-ondersteuning)
          if ((el.src || '').startsWith('chrome-extension://')) continue;
          let ist = doc.head.querySelector(`style[${SHADOW_STYLE_ATTR}="1"]`);
          if (!isDark) {
            if (ist) ist.remove();
          } else {
            const icss = `
              html, body {
                background-color: #161d2b !important;
                color: #e2e8f0 !important;
              }
              a { color: ${accentLight} !important; }
              * { border-color: #26334a !important; }
            `;
            if (!ist) {
              ist = doc.createElement('style');
              ist.setAttribute(SHADOW_STYLE_ATTR, '1');
              doc.head.appendChild(ist);
            }
            if (ist.textContent !== icss) ist.textContent = icss;
          }
        } catch {
          // Cross-origin iframe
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
      syncShadowAndIframes(document, false, false, accent, accentLight, rgb);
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

        .d2l-widget,
        .d2l-widget-content,
        .d2l-widget-content-padding,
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
        .d2l-grid,
        .d2l-htmlblock-untrusted {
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

        #ufora-plus-course-switcher,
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
        #ufora-plus-course-ander-menu a {
          color: #e2e8f0 !important;
        }

        #ufora-plus-course-switcher .up-sw-item:hover,
        #ufora-plus-course-ander-menu a:hover {
          background: #223047 !important;
        }

        #ufora-plus-course-switcher .up-sw-item.is-current,
        #ufora-plus-course-switcher .up-sw-home.is-current {
          background: rgba(${r}, ${g}, ${b}, 0.24) !important;
          color: ${accentLight} !important;
        }

        header .d2l-navigation-s-logo-wrapper img,
        header d2l-navigation-link-image img {
          filter: brightness(0) invert(1) !important;
        }
      `;
    }

    style.textContent = css;
    syncShadowAndIframes(document, isDark, isCustomAccent, accent, accentLight, rgb);
  }

  function scheduleShadowSync() {
    if (shadowScanTimer) clearTimeout(shadowScanTimer);
    shadowScanTimer = setTimeout(() => {
      const isDark = resolveDarkMode(currentTheme);
      const accent = normalizeHex(currentAccent);
      const isCustomAccent = accent !== DEFAULT_ACCENT;
      if (!isDark && !isCustomAccent) return;
      syncShadowAndIframes(document, isDark, isCustomAccent, accent, lightenHex(accent, 0.28), hexToRgb(accent));
    }, 200);
  }

  function init() {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['settings'], (data) => {
        if (chrome.runtime.lastError) return;
        currentTheme = data.settings?.theme || 'light';
        currentAccent = normalizeHex(data.settings?.accentColor || DEFAULT_ACCENT);
        applyThemeStyles();

        // Brightspace webcomponents (d2l-navigation-main-footer, d2l-card, ...) laden asynchroon
        const startObserving = () => {
          scheduleShadowSync();
          setTimeout(scheduleShadowSync, 800);
          setTimeout(scheduleShadowSync, 2000);
          if (document.body && typeof MutationObserver !== 'undefined') {
            const obs = new MutationObserver(scheduleShadowSync);
            obs.observe(document.body, { childList: true, subtree: true });
            setTimeout(() => obs.disconnect(), 12000);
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
