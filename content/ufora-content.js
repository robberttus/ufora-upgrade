(() => {
  'use strict';

  const path = window.location.pathname;
  const ouMatch = /^\/d2l\/le\/content\/(\d+)/i.exec(path);
  if (!ouMatch) return;

  const orgUnitId = ouMatch[1];
  const isContentHome = /^\/d2l\/le\/content\/\d+(\/home)?\/?$/i.test(path);

  const HOST_ID = 'ufora-plus-content-host';
  const STYLE_ID = 'ufora-plus-content-page-css';
  const ACTIVE_CLASS = 'ufora-plus-content-active';
  const HIDDEN_CLASS = 'ufora-plus-content-hidden-sibling';

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE']);

  let settings = {
    renameDownloads: true,
    contentViewsEnabled: true,
    contentViewMode: 'ufora', // 'ufora' | 'continuous' | 'explorer'
  };

  let tocData = null; // { Modules: [...] }
  let tocLoading = false;
  let tocError = '';

  let hostEl = null;
  let shadowRoot = null;

  // UI-status voor Doorlopend & Bestandsbeheer
  const collapsedCenterModules = new Set();
  const collapsedSidebarModules = new Set();
  let explorerCurrentPath = []; // array van ModuleIds, [] = root
  let explorerHistory = [];
  let searchQuery = '';

  /* ==========================================================================
     Brightspace TOC API (same-origin op ufora.ugent.be)
     ========================================================================== */

  async function getLeVersion() {
    const cached = sessionStorage.getItem('ufora_plus_le_ver');
    if (cached) return cached;
    try {
      const res = await fetch('/d2l/api/versions/', { credentials: 'same-origin' });
      if (res.ok) {
        const list = await res.json();
        const le = Array.isArray(list) ? list.find((v) => v.ProductCode === 'le')?.LatestVersion : null;
        if (le) {
          sessionStorage.setItem('ufora_plus_le_ver', le);
          return le;
        }
      }
    } catch {
      // Fallback
    }
    return '1.67';
  }

  function collectAllTopics(modules, out = []) {
    if (!Array.isArray(modules)) return out;
    for (const mod of modules) {
      if (Array.isArray(mod.Topics)) {
        for (const t of mod.Topics) {
          out.push({
            topicId: t.TopicId || t.Identifier || null,
            url: t.Url || '',
            title: t.Title || '',
          });
        }
      }
      if (Array.isArray(mod.Modules)) {
        collectAllTopics(mod.Modules, out);
      }
    }
    return out;
  }

  async function fetchCourseToc() {
    if (tocLoading) return tocData;
    tocLoading = true;
    tocError = '';
    try {
      const leVer = await getLeVersion();
      const res = await fetch(`/d2l/api/le/${leVer}/${orgUnitId}/content/toc`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`Kon cursusinhoud niet ophalen (HTTP ${res.status}).`);
      }
      const data = await res.json();
      tocData = data && Array.isArray(data.Modules) ? data : { Modules: [] };

      // Registreer direct alle topic-titels voor download-hernoeming (ook op standaard Ufora!)
      const topics = collectAllTopics(tocData.Modules);
      if (topics.length > 0 && chrome?.runtime?.id) {
        try {
          chrome.runtime.sendMessage({
            type: 'REGISTER_CONTENT_TOPICS',
            orgUnitId,
            topics,
          });
        } catch {
          // Negeer
        }
      }
    } catch (err) {
      tocError = err?.message || 'Kon cursusinhoud niet laden.';
    } finally {
      tocLoading = false;
    }
    return tocData;
  }

  /* ==========================================================================
     Bestandstype-detectie & download-helpers
     ========================================================================== */

  function getFileMeta(topic) {
    const url = (topic?.Url || '').toLowerCase().split('?')[0];
    const typeId = (topic?.TypeIdentifier || '').toLowerCase();

    const extMatch = /\.([a-z0-9]{1,8})$/i.exec(url);
    const ext = extMatch ? extMatch[1].toLowerCase() : '';

    if (ext === 'pdf') return { badge: 'PDF', cls: 'b-pdf', label: 'PDF-document', downloadable: true };
    if (ext === 'ppt' || ext === 'pptx' || ext === 'odp') return { badge: 'PPT', cls: 'b-ppt', label: 'PowerPoint', downloadable: true };
    if (ext === 'doc' || ext === 'docx' || ext === 'odt' || ext === 'rtf') return { badge: 'DOC', cls: 'b-doc', label: 'Word-document', downloadable: true };
    if (ext === 'xls' || ext === 'xlsx' || ext === 'csv' || ext === 'ods') return { badge: 'XLS', cls: 'b-xls', label: 'Spreadsheet', downloadable: true };
    if (ext === 'zip' || ext === 'rar' || ext === '7z' || ext === 'tar' || ext === 'gz') return { badge: 'ZIP', cls: 'b-zip', label: 'Archiefbestand', downloadable: true };
    if (['mp4', 'mov', 'avi', 'mkv', 'webm', 'mp3', 'wav'].includes(ext)) return { badge: 'MEDIA', cls: 'b-media', label: 'Audio / Video', downloadable: true };
    if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(ext)) return { badge: 'IMG', cls: 'b-img', label: 'Afbeelding', downloadable: true };
    if (['py', 'ipynb', 'js', 'ts', 'java', 'c', 'cpp', 'h', 'm', 'r', 'sql', 'txt', 'md', 'json', 'xml'].includes(ext)) {
      return { badge: ext.toUpperCase(), cls: 'b-code', label: `${ext.toUpperCase()}-bestand`, downloadable: true };
    }
    if (ext === 'html' || ext === 'htm') {
      return { badge: 'PAG', cls: 'b-html', label: 'Webpagina', downloadable: false };
    }

    if (typeId.includes('dropbox') || /\/dropbox\//i.test(url)) {
      return { badge: 'OPDR', cls: 'b-task', label: 'Opdracht', downloadable: false };
    }
    if (typeId.includes('quiz') || /\/quizzing\//i.test(url)) {
      return { badge: 'TEST', cls: 'b-task', label: 'Test / Quiz', downloadable: false };
    }
    if (typeId.includes('discussion') || /\/discussions\//i.test(url)) {
      return { badge: 'DISC', cls: 'b-link', label: 'Discussie', downloadable: false };
    }
    if (typeId === 'link' || /^https?:\/\//i.test(url)) {
      return { badge: 'LINK', cls: 'b-link', label: 'Weblink', downloadable: false };
    }
    if (typeId === 'file' || url.startsWith('/content/enforced/')) {
      return { badge: ext ? ext.toUpperCase() : 'BEST', cls: 'b-file', label: 'Bestand', downloadable: true };
    }

    return { badge: 'ITEM', cls: 'b-file', label: 'Inhoudsitem', downloadable: false };
  }

  function getTopicViewUrl(topic) {
    const topicId = topic.TopicId || topic.Identifier;
    if (topicId) {
      return `/d2l/le/content/${orgUnitId}/viewContent/${topicId}/View`;
    }
    return topic.Url || '#';
  }

  function getTopicDownloadUrl(topic) {
    const topicId = topic.TopicId || topic.Identifier;
    if (topicId) {
      return `${window.location.origin}/d2l/le/content/${orgUnitId}/topics/files/download/${topicId}/DirectFileTopicDownload`;
    }
    if (topic.Url) {
      return new URL(topic.Url, window.location.origin).toString();
    }
    return null;
  }

  function triggerDownload(topic) {
    const downloadUrl = getTopicDownloadUrl(topic);
    if (!downloadUrl) return;
    try {
      if (chrome?.runtime?.id) {
        chrome.runtime.sendMessage({
          type: 'DOWNLOAD_UFORA_FILE',
          url: downloadUrl,
          fileUrl: topic.Url || '',
          topicId: topic.TopicId || topic.Identifier || null,
          title: topic.Title || '',
        });
        return;
      }
    } catch {
      // Fallback
    }
    window.open(downloadUrl, '_blank', 'noopener');
  }

  function countItemsRecursive(mod) {
    let count = Array.isArray(mod.Topics) ? mod.Topics.length : 0;
    if (Array.isArray(mod.Modules)) {
      for (const sub of mod.Modules) count += countItemsRecursive(sub);
    }
    return count;
  }

  function findModuleByPath(rootModules, idPath) {
    let currentList = rootModules || [];
    let currentMod = null;
    const crumbs = [];
    for (const id of idPath) {
      const found = currentList.find((m) => String(m.ModuleId) === String(id));
      if (!found) break;
      currentMod = found;
      crumbs.push({ id: found.ModuleId, title: found.Title || 'Map' });
      currentList = found.Modules || [];
    }
    return { module: currentMod, crumbs };
  }

  function collectAllModuleIds(modules, out = []) {
    if (!Array.isArray(modules)) return out;
    for (const mod of modules) {
      out.push(String(mod.ModuleId));
      if (Array.isArray(mod.Modules)) collectAllModuleIds(mod.Modules, out);
    }
    return out;
  }

  function searchInModules(modules, query, pathNames = [], results = []) {
    const q = query.toLowerCase();
    for (const mod of modules || []) {
      const nextPath = [...pathNames, mod.Title || 'Map'];
      if (Array.isArray(mod.Topics)) {
        for (const t of mod.Topics) {
          const hay = `${t.Title || ''} ${t.Url || ''}`.toLowerCase();
          if (hay.includes(q)) {
            results.push({ kind: 'topic', topic: t, folderPath: nextPath.join(' › ') });
          }
        }
      }
      if (Array.isArray(mod.Modules)) {
        searchInModules(mod.Modules, query, nextPath, results);
      }
    }
    return results;
  }

  /* ==========================================================================
     Pagina-inbedding (onder de blauwe Ufora-header, zonder header te breken)
     ========================================================================== */

  function injectPageStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      html.${ACTIVE_CLASS} .${HIDDEN_CLASS} {
        display: none !important;
      }
      #${HOST_ID} {
        display: block !important;
        width: 100% !important;
        position: relative !important;
        z-index: 1 !important;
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

  function isProtectedEl(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.id === HOST_ID) return true;
    const tag = el.tagName.toLowerCase();
    if (tag.includes('dialog') || tag.includes('toast') || tag.includes('dropdown') || tag === 'd2l-skip-nav') {
      return true;
    }
    const role = (el.getAttribute('role') || '').toLowerCase();
    return role === 'dialog' || role === 'alertdialog' || role === 'status';
  }

  function markNativeContentSiblings(headerEl, hide) {
    if (!headerEl || !document.body) return null;
    let current = headerEl;
    while (current && current !== document.body && current.parentElement) {
      const parent = current.parentElement;
      for (const sib of Array.from(parent.children)) {
        if (sib === current || isProtectedEl(sib)) continue;
        if (hide) sib.classList.add(HIDDEN_CLASS);
        else sib.classList.remove(HIDDEN_CLASS);
      }
      if (parent === document.body) return current;
      current = parent;
    }
    return null;
  }

  function ensureHostMounted() {
    if (!isContentHome || !document.body) return;
    if (!settings.contentViewsEnabled) {
      document.documentElement.classList.remove(ACTIVE_CLASS);
      const h = findHeaderElement();
      if (h) markNativeContentSiblings(h, false);
      if (hostEl && hostEl.parentNode) hostEl.remove();
      hostEl = null;
      shadowRoot = null;
      return;
    }

    injectPageStyles();
    const headerEl = findHeaderElement();
    if (!headerEl) return;

    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = HOST_ID;
      shadowRoot = hostEl.attachShadow({ mode: 'closed' });
      buildShadowShell();
    }

    const useCustomView = settings.contentViewMode === 'continuous' || settings.contentViewMode === 'explorer';
    const topBranch = markNativeContentSiblings(headerEl, useCustomView);
    document.documentElement.classList.toggle(ACTIVE_CLASS, useCustomView);

    if (topBranch && topBranch.parentNode === document.body) {
      if (hostEl.parentNode !== document.body || topBranch.nextSibling !== hostEl) {
        document.body.insertBefore(hostEl, topBranch.nextSibling);
      }
    }

    renderUi();
  }

  /* ==========================================================================
     Shadow DOM UI (Standaard / Doorlopend / Bestandsbeheer)
     ========================================================================== */

  function buildShadowShell() {
    shadowRoot.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .wrap {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
          color: #0f172a;
          background: #ffffff;
          font-size: 14px;
          line-height: 1.45;
        }
        .switcher-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 10px;
          padding: 10px 24px;
          background: #f8fafc;
          border-bottom: 1px solid #e2e8f0;
        }
        .switcher-left, .switcher-right {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .seg {
          display: inline-flex;
          background: #e9eef5;
          border: 1px solid #d5dfec;
          border-radius: 9px;
          padding: 2px;
          gap: 2px;
        }
        .seg-btn {
          border: none;
          background: transparent;
          color: #475569;
          font-size: 13px;
          font-weight: 600;
          padding: 5px 12px;
          border-radius: 7px;
          cursor: pointer;
          transition: background 0.12s ease, color 0.12s ease;
        }
        .seg-btn:hover { color: #0f172a; }
        .seg-btn.active {
          background: #ffffff;
          color: #1e64c8;
          box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
        }
        .btn {
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #1e293b;
          font-size: 12.5px;
          font-weight: 600;
          padding: 5px 11px;
          border-radius: 8px;
          cursor: pointer;
        }
        .btn:hover { border-color: #1e64c8; color: #1e64c8; }
        .btn:disabled { opacity: 0.45; cursor: default; }
        .search-input {
          padding: 6px 11px;
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          font-size: 13px;
          width: 220px;
          background: #ffffff;
          color: #0f172a;
          outline: none;
        }
        .search-input:focus {
          border-color: #1e64c8;
          box-shadow: 0 0 0 3px rgba(30, 100, 200, 0.12);
        }

        /* Gedeelde 2-koloms layout */
        .workspace {
          display: grid;
          grid-template-columns: 270px minmax(0, 1fr);
          min-height: calc(100vh - 170px);
          background: #ffffff;
        }
        .sidebar {
          border-right: 1px solid #e2e8f0;
          background: #fafbfd;
          padding: 14px 12px 24px;
        }
        .sidebar-title {
          font-size: 11.5px;
          font-weight: 750;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #64748b;
          padding: 0 8px 8px;
        }
        .tree-node { margin-left: 0; }
        .tree-children {
          margin-left: 14px;
          border-left: 1px solid #e2e8f0;
          padding-left: 6px;
        }
        .tree-row {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 5px 6px;
          border-radius: 7px;
          cursor: pointer;
          font-size: 13px;
          color: #334155;
          user-select: none;
        }
        .tree-row:hover { background: #edf2f9; color: #0f172a; }
        .tree-row.active {
          background: #e8f0fe;
          color: #1e64c8;
          font-weight: 650;
        }
        .chev {
          width: 18px;
          height: 18px;
          border: none;
          background: transparent;
          color: #64748b;
          font-size: 11px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          border-radius: 4px;
          flex-shrink: 0;
          padding: 0;
        }
        .chev:hover { background: #dbe4f0; color: #0f172a; }
        .chev.empty { visibility: hidden; pointer-events: none; }
        .tree-label {
          flex: 1;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .content-pane {
          padding: 18px 26px 40px;
          min-width: 0;
        }

        /* Doorlopend — accordions */
        .mod-card {
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          background: #ffffff;
          margin-bottom: 14px;
          overflow: hidden;
        }
        .mod-card.is-sub {
          margin: 10px 0 4px 16px;
          border-color: #e6ecf4;
          border-radius: 10px;
        }
        .mod-card.flash {
          box-shadow: 0 0 0 2.5px #1e64c8;
          transition: box-shadow 0.3s ease;
        }
        .mod-header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 11px 14px;
          background: #f8fafc;
          border-bottom: 1px solid #eef2f6;
          cursor: pointer;
          user-select: none;
        }
        .mod-card.is-collapsed .mod-header { border-bottom: none; }
        .mod-header:hover { background: #f1f5f9; }
        .mod-title {
          font-weight: 700;
          font-size: 14.5px;
          color: #0f172a;
          flex: 1;
        }
        .mod-count {
          font-size: 12px;
          font-weight: 600;
          color: #64748b;
          background: #e9eef5;
          padding: 2px 8px;
          border-radius: 999px;
        }
        .mod-body {
          padding: 6px 12px 10px;
        }
        .mod-card.is-collapsed > .mod-body { display: none; }

        /* Topic-rijen */
        .topic-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 8px;
          border-radius: 8px;
          border-bottom: 1px solid #f1f5f9;
        }
        .topic-row:last-child { border-bottom: none; }
        .topic-row:hover { background: #f8fafc; }
        .topic-link {
          flex: 1;
          min-width: 0;
          color: #0f172a;
          text-decoration: none;
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .topic-link:hover { color: #1e64c8; text-decoration: underline; }
        .topic-path {
          font-size: 12px;
          color: #64748b;
          margin-left: 6px;
        }
        .dl-btn {
          border: 1px solid #d5dfec;
          background: #ffffff;
          color: #1e64c8;
          font-size: 12px;
          font-weight: 600;
          padding: 4px 10px;
          border-radius: 7px;
          cursor: pointer;
          flex-shrink: 0;
        }
        .dl-btn:hover {
          background: #1e64c8;
          border-color: #1e64c8;
          color: #ffffff;
        }

        /* Type-badges */
        .badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 44px;
          padding: 2px 6px;
          border-radius: 6px;
          font-size: 10.5px;
          font-weight: 750;
          letter-spacing: 0.03em;
          flex-shrink: 0;
        }
        .b-pdf { background: #fee2e2; color: #b91c1c; }
        .b-ppt { background: #ffedd5; color: #c2410c; }
        .b-doc { background: #dbeafe; color: #1d4ed8; }
        .b-xls { background: #dcfce7; color: #15803d; }
        .b-zip { background: #fef3c7; color: #92400e; }
        .b-media { background: #f3e8ff; color: #7e22ce; }
        .b-img { background: #fce7f3; color: #be185d; }
        .b-code { background: #e2e8f0; color: #334155; }
        .b-html { background: #e0f2fe; color: #0369a1; }
        .b-link { background: #e8f0fe; color: #1e64c8; }
        .b-task { background: #fff1f2; color: #be123c; }
        .b-file { background: #f1f5f9; color: #475569; }

        /* Bestandsbeheer (Windows Verkenner / Teams stijl) */
        .breadcrumbs {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 4px;
          padding: 8px 12px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 9px;
          margin-bottom: 14px;
          font-size: 13px;
        }
        .crumb {
          border: none;
          background: transparent;
          color: #1e64c8;
          font-weight: 600;
          font-size: 13px;
          cursor: pointer;
          padding: 2px 6px;
          border-radius: 6px;
        }
        .crumb:hover { background: #e8f0fe; }
        .crumb.current { color: #0f172a; cursor: default; }
        .crumb.current:hover { background: transparent; }
        .crumb-sep { color: #94a3b8; }

        .explorer-table {
          width: 100%;
          border-collapse: collapse;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          overflow: hidden;
        }
        .explorer-table th {
          text-align: left;
          font-size: 12px;
          font-weight: 700;
          color: #64748b;
          background: #f8fafc;
          padding: 9px 14px;
          border-bottom: 1px solid #e2e8f0;
        }
        .explorer-table td {
          padding: 9px 14px;
          border-bottom: 1px solid #f1f5f9;
          vertical-align: middle;
        }
        .explorer-table tr:last-child td { border-bottom: none; }
        .explorer-row { cursor: pointer; }
        .explorer-row:hover { background: #f4f8ff; }
        .exp-name {
          display: flex;
          align-items: center;
          gap: 10px;
          font-weight: 500;
          color: #0f172a;
        }
        .folder-icon {
          font-size: 18px;
          line-height: 1;
          flex-shrink: 0;
        }
        .exp-type {
          font-size: 12.5px;
          color: #64748b;
          white-space: nowrap;
        }
        .exp-actions {
          text-align: right;
          white-space: nowrap;
        }

        .state-box {
          padding: 40px 20px;
          text-align: center;
          color: #64748b;
          font-size: 14px;
        }
        .hidden { display: none !important; }

        @media (max-width: 820px) {
          .workspace { grid-template-columns: 1fr; }
          .sidebar { border-right: none; border-bottom: 1px solid #e2e8f0; }
        }
      </style>
      <div class="wrap">
        <div class="switcher-bar">
          <div class="switcher-left">
            <div class="seg" role="tablist" aria-label="Inhoudsweergave">
              <button class="seg-btn" data-mode="ufora" type="button">Standaard Ufora</button>
              <button class="seg-btn" data-mode="continuous" type="button">Doorlopend</button>
              <button class="seg-btn" data-mode="explorer" type="button">Bestandsbeheer</button>
            </div>
          </div>
          <div id="customControls" class="switcher-right hidden">
            <button id="expandAllBtn" class="btn hidden" type="button">Alles uitklappen</button>
            <button id="collapseAllBtn" class="btn hidden" type="button">Alles inklappen</button>
            <button id="expBackBtn" class="btn hidden" type="button">← Terug</button>
            <button id="expUpBtn" class="btn hidden" type="button">↑ Omhoog</button>
            <input id="contentSearch" class="search-input" type="search" placeholder="Zoek in inhoud..." />
          </div>
        </div>
        <div id="workspace" class="workspace hidden">
          <aside class="sidebar">
            <div id="sidebarTitle" class="sidebar-title">Mappen</div>
            <div id="sidebarTree"></div>
          </aside>
          <section id="contentPane" class="content-pane"></section>
        </div>
      </div>
    `;

    shadowRoot.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.mode;
        if (!nextMode || nextMode === settings.contentViewMode) return;
        settings.contentViewMode = nextMode;
        searchQuery = '';
        const searchEl = shadowRoot.getElementById('contentSearch');
        if (searchEl) searchEl.value = '';

        try {
          if (chrome?.runtime?.id) {
            chrome.runtime.sendMessage({
              type: 'UPDATE_SETTINGS',
              settings: { contentViewMode: nextMode },
            });
          }
        } catch {
          // Negeer
        }

        ensureHostMounted();
        if ((nextMode === 'continuous' || nextMode === 'explorer') && !tocData && !tocLoading) {
          fetchCourseToc().then(() => renderUi());
        }
      });
    });

    shadowRoot.getElementById('expandAllBtn').addEventListener('click', () => {
      collapsedCenterModules.clear();
      collapsedSidebarModules.clear();
      renderUi();
    });

    shadowRoot.getElementById('collapseAllBtn').addEventListener('click', () => {
      const allIds = collectAllModuleIds(tocData?.Modules || []);
      collapsedCenterModules.clear();
      collapsedSidebarModules.clear();
      for (const id of allIds) {
        collapsedCenterModules.add(id);
        collapsedSidebarModules.add(id);
      }
      renderUi();
    });

    shadowRoot.getElementById('expBackBtn').addEventListener('click', () => {
      if (explorerHistory.length > 0) {
        explorerCurrentPath = explorerHistory.pop();
        renderUi();
      }
    });

    shadowRoot.getElementById('expUpBtn').addEventListener('click', () => {
      if (explorerCurrentPath.length > 0) {
        explorerHistory.push([...explorerCurrentPath]);
        explorerCurrentPath = explorerCurrentPath.slice(0, -1);
        renderUi();
      }
    });

    shadowRoot.getElementById('contentSearch').addEventListener('input', (e) => {
      searchQuery = (e.target.value || '').trim();
      renderUi();
    });
  }

  function renderUi() {
    if (!shadowRoot) return;

    const mode = settings.contentViewMode || 'ufora';
    shadowRoot.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    const isCustom = mode === 'continuous' || mode === 'explorer';
    shadowRoot.getElementById('customControls').classList.toggle('hidden', !isCustom);
    shadowRoot.getElementById('workspace').classList.toggle('hidden', !isCustom);

    if (!isCustom) return;

    shadowRoot.getElementById('expandAllBtn').classList.toggle('hidden', mode !== 'continuous');
    shadowRoot.getElementById('collapseAllBtn').classList.toggle('hidden', mode !== 'continuous');
    shadowRoot.getElementById('expBackBtn').classList.toggle('hidden', mode !== 'explorer');
    shadowRoot.getElementById('expUpBtn').classList.toggle('hidden', mode !== 'explorer');
    shadowRoot.getElementById('expBackBtn').disabled = explorerHistory.length === 0;
    shadowRoot.getElementById('expUpBtn').disabled = explorerCurrentPath.length === 0;

    const pane = shadowRoot.getElementById('contentPane');
    const sidebarTree = shadowRoot.getElementById('sidebarTree');
    const sidebarTitle = shadowRoot.getElementById('sidebarTitle');

    if (tocLoading && !tocData) {
      sidebarTree.textContent = '';
      pane.innerHTML = '<div class="state-box">Cursusinhoud laden...</div>';
      return;
    }

    if (tocError && !tocData) {
      sidebarTree.textContent = '';
      pane.textContent = '';
      const box = document.createElement('div');
      box.className = 'state-box';
      box.textContent = tocError;
      pane.appendChild(box);
      return;
    }

    const modules = tocData?.Modules || [];

    if (mode === 'continuous') {
      sidebarTitle.textContent = 'Overzicht';
      renderSidebarTree(sidebarTree, modules, [], 'continuous');
      renderContinuousPane(pane, modules);
    } else {
      sidebarTitle.textContent = 'Mappen';
      renderSidebarTree(sidebarTree, modules, [], 'explorer');
      renderExplorerPane(pane, modules);
    }
  }

  function renderSidebarTree(container, modules, parentPath, mode) {
    container.textContent = '';

    if (mode === 'explorer') {
      const rootRow = document.createElement('div');
      rootRow.className = 'tree-row' + (explorerCurrentPath.length === 0 ? ' active' : '');
      const icon = document.createElement('span');
      icon.textContent = '📁';
      const lbl = document.createElement('span');
      lbl.className = 'tree-label';
      lbl.textContent = 'Alle inhoud';
      rootRow.append(icon, lbl);
      rootRow.addEventListener('click', () => {
        if (explorerCurrentPath.length > 0) {
          explorerHistory.push([...explorerCurrentPath]);
          explorerCurrentPath = [];
          renderUi();
        }
      });
      container.appendChild(rootRow);
    }

    const buildNodes = (modList, pathSoFar, targetEl) => {
      for (const mod of modList) {
        const modId = String(mod.ModuleId);
        const modPath = [...pathSoFar, modId];
        const hasSubs = Array.isArray(mod.Modules) && mod.Modules.length > 0;
        const isCollapsed = collapsedSidebarModules.has(modId);

        const node = document.createElement('div');
        node.className = 'tree-node';

        const row = document.createElement('div');
        const isCurrentExplorer =
          mode === 'explorer' &&
          explorerCurrentPath.length === modPath.length &&
          explorerCurrentPath.every((v, idx) => String(v) === modPath[idx]);
        row.className = 'tree-row' + (isCurrentExplorer ? ' active' : '');

        const chev = document.createElement('button');
        chev.type = 'button';
        chev.className = 'chev' + (hasSubs ? '' : ' empty');
        chev.textContent = isCollapsed ? '▸' : '▾';
        chev.addEventListener('click', (e) => {
          e.stopPropagation();
          if (collapsedSidebarModules.has(modId)) collapsedSidebarModules.delete(modId);
          else collapsedSidebarModules.add(modId);
          renderUi();
        });

        row.appendChild(chev);

        if (mode === 'explorer') {
          const fIcon = document.createElement('span');
          fIcon.textContent = isCurrentExplorer ? '📂' : '📁';
          row.appendChild(fIcon);
        }

        const lbl = document.createElement('span');
        lbl.className = 'tree-label';
        lbl.textContent = mod.Title || 'Map';
        lbl.title = mod.Title || 'Map';
        row.appendChild(lbl);

        row.addEventListener('click', () => {
          if (mode === 'continuous') {
            // Klap alle oudermodules + doelmodule open en scroll er soepel naartoe
            for (const id of modPath) collapsedCenterModules.delete(id);
            renderUi();
            requestAnimationFrame(() => {
              const targetCard = shadowRoot.querySelector(`[data-mod-id="${modId}"]`);
              if (targetCard) {
                targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
                targetCard.classList.add('flash');
                setTimeout(() => targetCard.classList.remove('flash'), 900);
              }
            });
          } else {
            explorerHistory.push([...explorerCurrentPath]);
            explorerCurrentPath = modPath;
            searchQuery = '';
            const searchEl = shadowRoot.getElementById('contentSearch');
            if (searchEl) searchEl.value = '';
            renderUi();
          }
        });

        node.appendChild(row);

        if (hasSubs && !isCollapsed) {
          const childrenWrap = document.createElement('div');
          childrenWrap.className = 'tree-children';
          buildNodes(mod.Modules, modPath, childrenWrap);
          node.appendChild(childrenWrap);
        }

        targetEl.appendChild(node);
      }
    };

    buildNodes(modules, parentPath, container);
  }

  function createTopicRow(topic, folderPathLabel = '') {
    const meta = getFileMeta(topic);
    const row = document.createElement('div');
    row.className = 'topic-row';

    const badge = document.createElement('span');
    badge.className = `badge ${meta.cls}`;
    badge.textContent = meta.badge;

    const link = document.createElement('a');
    link.className = 'topic-link';
    link.href = getTopicViewUrl(topic);
    link.textContent = topic.Title || 'Bestand';
    link.title = topic.Title || '';
    if (meta.badge === 'LINK' && /^https?:\/\//i.test(topic.Url || '')) {
      link.href = topic.Url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }

    row.append(badge, link);

    if (folderPathLabel) {
      const pathSpan = document.createElement('span');
      pathSpan.className = 'topic-path';
      pathSpan.textContent = folderPathLabel;
      row.appendChild(pathSpan);
    }

    if (meta.downloadable) {
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'dl-btn';
      dlBtn.textContent = 'Download';
      dlBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        triggerDownload(topic);
      });
      row.appendChild(dlBtn);
    }

    return row;
  }

  function renderContinuousPane(pane, modules) {
    pane.textContent = '';

    if (searchQuery) {
      const matches = searchInModules(modules, searchQuery);
      if (matches.length === 0) {
        const box = document.createElement('div');
        box.className = 'state-box';
        box.textContent = `Geen resultaten gevonden voor "${searchQuery}".`;
        pane.appendChild(box);
        return;
      }
      const card = document.createElement('div');
      card.className = 'mod-card';
      const body = document.createElement('div');
      body.className = 'mod-body';
      for (const m of matches) {
        body.appendChild(createTopicRow(m.topic, m.folderPath));
      }
      card.appendChild(body);
      pane.appendChild(card);
      return;
    }

    if (modules.length === 0) {
      const box = document.createElement('div');
      box.className = 'state-box';
      box.textContent = 'Deze cursus bevat nog geen inhoud.';
      pane.appendChild(box);
      return;
    }

    const buildModuleCard = (mod, isSub = false) => {
      const modId = String(mod.ModuleId);
      const isCollapsed = collapsedCenterModules.has(modId);

      const card = document.createElement('div');
      card.className = 'mod-card' + (isSub ? ' is-sub' : '') + (isCollapsed ? ' is-collapsed' : '');
      card.dataset.modId = modId;

      const header = document.createElement('div');
      header.className = 'mod-header';

      const chev = document.createElement('span');
      chev.className = 'chev';
      chev.textContent = isCollapsed ? '▸' : '▾';

      const title = document.createElement('span');
      title.className = 'mod-title';
      title.textContent = mod.Title || 'Module';

      const totalCount = countItemsRecursive(mod);
      const countEl = document.createElement('span');
      countEl.className = 'mod-count';
      countEl.textContent = `${totalCount} ${totalCount === 1 ? 'item' : 'items'}`;

      header.append(chev, title, countEl);
      header.addEventListener('click', () => {
        if (collapsedCenterModules.has(modId)) collapsedCenterModules.delete(modId);
        else collapsedCenterModules.add(modId);
        renderUi();
      });

      const body = document.createElement('div');
      body.className = 'mod-body';

      const topics = Array.isArray(mod.Topics) ? mod.Topics : [];
      for (const topic of topics) {
        body.appendChild(createTopicRow(topic));
      }

      const subMods = Array.isArray(mod.Modules) ? mod.Modules : [];
      for (const sub of subMods) {
        body.appendChild(buildModuleCard(sub, true));
      }

      if (topics.length === 0 && subMods.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'padding:8px;color:#94a3b8;font-size:13px;';
        empty.textContent = 'Geen items in deze map.';
        body.appendChild(empty);
      }

      card.append(header, body);
      return card;
    };

    for (const mod of modules) {
      pane.appendChild(buildModuleCard(mod, false));
    }
  }

  function renderExplorerPane(pane, modules) {
    pane.textContent = '';

    // Broodkruimelpad
    const { module: currentMod, crumbs } = findModuleByPath(modules, explorerCurrentPath);
    const bc = document.createElement('div');
    bc.className = 'breadcrumbs';

    const rootCrumb = document.createElement('button');
    rootCrumb.type = 'button';
    rootCrumb.className = 'crumb' + (crumbs.length === 0 ? ' current' : '');
    rootCrumb.textContent = 'Alle inhoud';
    rootCrumb.addEventListener('click', () => {
      if (explorerCurrentPath.length > 0) {
        explorerHistory.push([...explorerCurrentPath]);
        explorerCurrentPath = [];
        renderUi();
      }
    });
    bc.appendChild(rootCrumb);

    crumbs.forEach((c, idx) => {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '›';
      bc.appendChild(sep);

      const btn = document.createElement('button');
      btn.type = 'button';
      const isLast = idx === crumbs.length - 1;
      btn.className = 'crumb' + (isLast ? ' current' : '');
      btn.textContent = c.title;
      if (!isLast) {
        btn.addEventListener('click', () => {
          explorerHistory.push([...explorerCurrentPath]);
          explorerCurrentPath = crumbs.slice(0, idx + 1).map((x) => String(x.id));
          renderUi();
        });
      }
      bc.appendChild(btn);
    });
    pane.appendChild(bc);

    // Zoekmodus in bestandsbeheer
    if (searchQuery) {
      const matches = searchInModules(modules, searchQuery);
      if (matches.length === 0) {
        const box = document.createElement('div');
        box.className = 'state-box';
        box.textContent = `Geen bestanden gevonden voor "${searchQuery}".`;
        pane.appendChild(box);
        return;
      }
      renderExplorerTable(pane, [], matches.map((m) => ({ ...m.topic, _folderHint: m.folderPath })));
      return;
    }

    const subFolders = currentMod ? currentMod.Modules || [] : modules;
    const files = currentMod ? currentMod.Topics || [] : [];

    if (subFolders.length === 0 && files.length === 0) {
      const box = document.createElement('div');
      box.className = 'state-box';
      box.textContent = 'Deze map is leeg.';
      pane.appendChild(box);
      return;
    }

    renderExplorerTable(pane, subFolders, files);
  }

  function renderExplorerTable(pane, folders, topics) {
    const table = document.createElement('table');
    table.className = 'explorer-table';

    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>Naam</th><th>Type</th><th style="text-align:right">Acties</th></tr>';
    table.appendChild(thead);

    const tbody = document.createElement('tbody');

    // 1. Mappen bovenaan (zoals Windows Verkenner & MS Teams)
    for (const folder of folders) {
      const tr = document.createElement('tr');
      tr.className = 'explorer-row';

      const tdName = document.createElement('td');
      const nameWrap = document.createElement('div');
      nameWrap.className = 'exp-name';
      const icon = document.createElement('span');
      icon.className = 'folder-icon';
      icon.textContent = '📁';
      const title = document.createElement('span');
      title.textContent = folder.Title || 'Map';
      nameWrap.append(icon, title);
      tdName.appendChild(nameWrap);

      const tdType = document.createElement('td');
      tdType.className = 'exp-type';
      const cnt = countItemsRecursive(folder);
      tdType.textContent = `Map · ${cnt} ${cnt === 1 ? 'item' : 'items'}`;

      const tdAct = document.createElement('td');
      tdAct.className = 'exp-actions';
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn';
      openBtn.textContent = 'Openen';
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        explorerHistory.push([...explorerCurrentPath]);
        explorerCurrentPath = [...explorerCurrentPath, String(folder.ModuleId)];
        renderUi();
      });
      tdAct.appendChild(openBtn);

      tr.addEventListener('click', () => {
        explorerHistory.push([...explorerCurrentPath]);
        explorerCurrentPath = [...explorerCurrentPath, String(folder.ModuleId)];
        renderUi();
      });

      tr.append(tdName, tdType, tdAct);
      tbody.appendChild(tr);
    }

    // 2. Bestanden en links eronder
    for (const topic of topics) {
      const meta = getFileMeta(topic);
      const tr = document.createElement('tr');
      tr.className = 'explorer-row';

      const tdName = document.createElement('td');
      const nameWrap = document.createElement('div');
      nameWrap.className = 'exp-name';

      const badge = document.createElement('span');
      badge.className = `badge ${meta.cls}`;
      badge.textContent = meta.badge;

      const link = document.createElement('a');
      link.className = 'topic-link';
      link.href = getTopicViewUrl(topic);
      link.textContent = topic.Title || 'Bestand';
      if (meta.badge === 'LINK' && /^https?:\/\//i.test(topic.Url || '')) {
        link.href = topic.Url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      link.addEventListener('click', (e) => e.stopPropagation());

      nameWrap.append(badge, link);
      if (topic._folderHint) {
        const hint = document.createElement('span');
        hint.className = 'topic-path';
        hint.textContent = topic._folderHint;
        nameWrap.appendChild(hint);
      }
      tdName.appendChild(nameWrap);

      const tdType = document.createElement('td');
      tdType.className = 'exp-type';
      tdType.textContent = meta.label;

      const tdAct = document.createElement('td');
      tdAct.className = 'exp-actions';
      if (meta.downloadable) {
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'dl-btn';
        dlBtn.textContent = 'Download';
        dlBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          triggerDownload(topic);
        });
        tdAct.appendChild(dlBtn);
      }

      tr.addEventListener('click', () => {
        if (link.target === '_blank') window.open(link.href, '_blank', 'noopener');
        else window.location.href = link.href;
      });

      tr.append(tdName, tdType, tdAct);
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    pane.appendChild(table);
  }

  /* ==========================================================================
     Start
     ========================================================================== */

  function init() {
    try {
      if (!chrome?.runtime?.id) return;
      chrome.storage.local.get(['settings'], (data) => {
        if (chrome.runtime.lastError) return;
        settings = {
          renameDownloads: data.settings?.renameDownloads !== false,
          contentViewsEnabled: data.settings?.contentViewsEnabled !== false,
          contentViewMode: data.settings?.contentViewMode || 'ufora',
        };

        // Haal TOC altijd op om download-bestandsnamen te registreren (en voor de nieuwe weergaves)
        fetchCourseToc().then(() => {
          if (isContentHome) renderUi();
        });

        if (isContentHome) {
          ensureHostMounted();
          const observer = new MutationObserver(() => {
            if (settings.contentViewsEnabled) ensureHostMounted();
          });
          if (document.body) {
            observer.observe(document.body, { childList: true, subtree: false });
            setTimeout(() => observer.disconnect(), 6000);
          }
        }
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes.settings?.newValue) return;
        const s = changes.settings.newValue;
        settings.renameDownloads = s.renameDownloads !== false;
        settings.contentViewsEnabled = s.contentViewsEnabled !== false;
        if (s.contentViewMode) settings.contentViewMode = s.contentViewMode;
        if (isContentHome) ensureHostMounted();
      });
    } catch {
      // Negeer
    }
  }

  init();
})();
