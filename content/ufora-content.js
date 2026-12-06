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
    theme: 'light',
    accentColor: '#1e64c8',
  };

  function isDarkThemeActive() {
    if (settings.theme === 'dark') return true;
    if (settings.theme === 'system') {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }

  function applyContentShadowTheme() {
    if (!shadowRoot) return;
    const isDark = isDarkThemeActive();
    const accent = /^#[0-9a-f]{6}$/i.test(settings.accentColor || '') ? settings.accentColor : '#1e64c8';
    let st = shadowRoot.getElementById('ufora-plus-content-theme-override');
    if (!isDark && accent.toLowerCase() === '#1e64c8') {
      if (st) st.remove();
      return;
    }
    if (!st) {
      st = document.createElement('style');
      st.id = 'ufora-plus-content-theme-override';
      shadowRoot.appendChild(st);
    }

    let css = `
      .tree-row.active,
      .topic-link:hover,
      .dl-btn,
      .zip-btn,
      .crumb:not(.current),
      .btn:hover,
      .thread-header:hover .thread-toggle {
        color: ${accent} !important;
      }
      .search-input:focus,
      .btn:hover,
      .thread-header:hover .thread-toggle {
        border-color: ${accent} !important;
      }
      .thread-gutter:hover .thread-line,
      .dl-btn:hover,
      .zip-btn:hover {
        background: ${accent} !important;
        border-color: ${accent} !important;
        color: #ffffff !important;
      }
    `;

    if (isDark) {
      css += `
        :host, .wrap, .workspace, .content-pane {
          background: #0f141e !important;
          color: #e2e8f0 !important;
        }
        .sidebar {
          background: #131a27 !important;
          border-right-color: #26334a !important;
          border-bottom-color: #26334a !important;
        }
        .sidebar-controls {
          border-bottom-color: #26334a !important;
        }
        .search-input {
          background: #1e293b !important;
          color: #f1f5f9 !important;
          border-color: #334155 !important;
        }
        .search-input::placeholder { color: #94a3b8 !important; }
        .btn, .dl-btn, .zip-btn {
          background: #1b2436 !important;
          border-color: #2c3a52 !important;
          color: #e2e8f0 !important;
        }
        .dl-btn, .zip-btn {
          color: ${accent} !important;
        }
        .btn:hover:not(:disabled) {
          background: #223047 !important;
          border-color: ${accent} !important;
          color: #ffffff !important;
        }
        .dl-btn:hover, .zip-btn:hover {
          background: ${accent} !important;
          border-color: ${accent} !important;
          color: #ffffff !important;
        }
        .sidebar-title, .thread-count, .topic-path, .exp-type, .crumb-sep, .state-box {
          color: #94a3b8 !important;
        }
        .tree-children { border-left-color: #2a3952 !important; }
        .thread-line { background: #2a3952 !important; }
        .tree-row { color: #cbd5e1 !important; }
        .tree-row:hover { background: #1e293b !important; color: #f8fafc !important; }
        .tree-row.active { background: #1e293b !important; color: ${accent} !important; }
        .chev { color: #94a3b8 !important; }
        .chev:hover { background: #223047 !important; color: #f8fafc !important; }
        .thread-header:hover, .topic-row:hover { background: #161d2b !important; }
        .thread-node.flash > .thread-header { background: #1e293b !important; }
        .thread-toggle {
          background: #1b2436 !important;
          border-color: #334155 !important;
          color: #cbd5e1 !important;
        }
        .thread-title,
        .thread-node.is-sub > .thread-header .thread-title,
        .topic-link,
        .crumb.current,
        .exp-name {
          color: #f1f5f9 !important;
        }
        .breadcrumbs-bar {
          background: #161d2b !important;
          border-color: #26334a !important;
        }
        .crumb:not(.current):hover {
          background: #223047 !important;
        }
        .explorer-table {
          background: #161d2b !important;
          border-color: #26334a !important;
        }
        .explorer-table th {
          background: #131a27 !important;
          color: #94a3b8 !important;
          border-bottom-color: #26334a !important;
        }
        .explorer-table td {
          background: transparent !important;
          border-bottom-color: #1f2a3d !important;
          color: #e2e8f0 !important;
        }
        .explorer-row:hover,
        .explorer-row:hover td {
          background: #1c2638 !important;
        }
      `;
    }
    st.textContent = css;
  }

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

  /* ==========================================================================
     Lichte, standaard PKZIP-builder (UTF-8 + CRC-32, geen externe libraries)
     ========================================================================== */

  const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      tbl[i] = c >>> 0;
    }
    return tbl;
  })();

  function computeCrc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function createZipBlob(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    const now = new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      ((now.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.path);
      const dataBytes = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const crc = computeCrc32(dataBytes);
      const size = dataBytes.length;

      // Local File Header (30 bytes + filename)
      const localHeader = new ArrayBuffer(30);
      const lv = new DataView(localHeader);
      lv.setUint32(0, 0x04034b50, true); // signature
      lv.setUint16(4, 20, true);         // version needed (2.0)
      lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
      lv.setUint16(8, 0, true);          // method 0 = STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);         // extra field len

      localParts.push(new Uint8Array(localHeader), nameBytes, dataBytes);

      // Central Directory Header (46 bytes + filename)
      const centralHeader = new ArrayBuffer(46);
      const cv = new DataView(centralHeader);
      cv.setUint32(0, 0x02014b50, true); // signature
      cv.setUint16(4, 20, true);         // version made by
      cv.setUint16(6, 20, true);         // version needed
      cv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cv.setUint16(10, 0, true);         // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);    // relative offset of local header

      centralParts.push(new Uint8Array(centralHeader), nameBytes);
      offset += 30 + nameBytes.length + size;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    // End of Central Directory Record (22 bytes)
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], {
      type: 'application/zip',
    });
  }

  function sanitizePathSegment(name, fallback = 'item') {
    const cleaned = (name || '')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .slice(0, 100)
      .trim();
    return cleaned || fallback;
  }

  function extractExt(str) {
    if (!str || typeof str !== 'string') return '';
    const clean = str.split('?')[0].split('#')[0];
    const base = clean.split('/').pop().split('\\').pop() || '';
    if (!base || /^DirectFileTopicDownload$/i.test(base)) return '';
    const m = /(\.[a-z0-9]{1,8})$/i.exec(base);
    return m ? m[1].toLowerCase() : '';
  }

  function parseDispositionFilename(headerVal) {
    if (!headerVal) return '';
    // RFC 5987: filename*=UTF-8''...
    const star = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i.exec(headerVal);
    if (star) {
      try {
        return decodeURIComponent(star[1].trim().replace(/^["']|["']$/g, ''));
      } catch {
        return star[1].trim();
      }
    }
    const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(headerVal);
    if (plain) {
      return (plain[1] || plain[2] || '').trim();
    }
    return '';
  }

  function collectDownloadableFiles(modules, folderParts = [], out = []) {
    for (const mod of modules || []) {
      const folderName = sanitizePathSegment(mod.Title, 'Map');
      const nextParts = [...folderParts, folderName];
      for (const topic of mod.Topics || []) {
        if (getFileMeta(topic).downloadable) {
          out.push({ topic, folderParts: nextParts });
        }
      }
      if (Array.isArray(mod.Modules) && mod.Modules.length > 0) {
        collectDownloadableFiles(mod.Modules, nextParts, out);
      }
    }
    return out;
  }

  function countDownloadableInModule(mod) {
    let count = 0;
    for (const t of mod.Topics || []) {
      if (getFileMeta(t).downloadable) count++;
    }
    for (const sub of mod.Modules || []) {
      count += countDownloadableInModule(sub);
    }
    return count;
  }

  function makeUniqueZipPath(folderParts, filename, usedPaths) {
    const ext = extractExt(filename);
    const base = ext ? filename.slice(0, -ext.length) : filename;
    const prefix = folderParts.length > 0 ? folderParts.join('/') + '/' : '';
    let candidate = `${prefix}${base}${ext}`;
    let n = 2;
    while (usedPaths.has(candidate.toLowerCase())) {
      candidate = `${prefix}${base} (${n++})${ext}`;
    }
    usedPaths.add(candidate.toLowerCase());
    return candidate;
  }

  async function downloadFolderAsZip(folderTitle, rootModules, directTopics, buttonEl) {
    const files = [];
    for (const topic of directTopics || []) {
      if (getFileMeta(topic).downloadable) {
        files.push({ topic, folderParts: [] });
      }
    }
    collectDownloadableFiles(rootModules || [], [], files);

    if (files.length === 0) {
      if (buttonEl) {
        const orig = buttonEl.textContent;
        buttonEl.textContent = 'Geen bestanden';
        setTimeout(() => { buttonEl.textContent = orig; }, 1600);
      }
      return;
    }

    const origText = buttonEl ? buttonEl.textContent : '';
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = `0/${files.length}...`;
    }

    const entries = [];
    const usedPaths = new Set();
    let completed = 0;
    const CONCURRENCY = 4;
    let cursor = 0;

    const worker = async () => {
      while (cursor < files.length) {
        const item = files[cursor++];
        const { topic, folderParts } = item;
        const primaryUrl = getTopicDownloadUrl(topic);
        const fallbackUrl = topic.Url ? new URL(topic.Url, window.location.origin).toString() : null;

        let res = null;
        try {
          if (primaryUrl) {
            res = await fetch(primaryUrl, { credentials: 'same-origin' });
          }
          if ((!res || !res.ok) && fallbackUrl && fallbackUrl !== primaryUrl) {
            res = await fetch(fallbackUrl, { credentials: 'same-origin' });
          }
          if (res && res.ok) {
            const buf = await res.arrayBuffer();
            const dispName = parseDispositionFilename(res.headers.get('content-disposition'));
            const urlFileName = (() => {
              try {
                const seg = new URL(topic.Url || res.url, window.location.origin).pathname.split('/').pop() || '';
                return decodeURIComponent(seg);
              } catch {
                return '';
              }
            })();

            const origFileName =
              (dispName && !/^DirectFileTopicDownload$/i.test(dispName) ? dispName : '') ||
              (urlFileName && !/^DirectFileTopicDownload$/i.test(urlFileName) ? urlFileName : '') ||
              sanitizePathSegment(topic.Title, 'bestand');

            let chosenFilename;
            if (settings.renameDownloads !== false && topic.Title) {
              const cleanTitle = sanitizePathSegment(topic.Title, 'bestand');
              const ext = extractExt(origFileName) || extractExt(topic.Url);
              chosenFilename =
                ext && !cleanTitle.toLowerCase().endsWith(ext)
                  ? cleanTitle + ext
                  : cleanTitle;
            } else {
              chosenFilename = sanitizePathSegment(origFileName, 'bestand');
            }

            const zipPath = makeUniqueZipPath(folderParts, chosenFilename, usedPaths);
            entries.push({ path: zipPath, data: new Uint8Array(buf) });
          }
        } catch {
          // Sla onbereikbaar bestand over zonder de hele zip af te breken
        } finally {
          completed++;
          if (buttonEl) {
            buttonEl.textContent = `${completed}/${files.length}...`;
          }
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker())
    );

    if (entries.length === 0) {
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = 'Mislukt';
        setTimeout(() => { buttonEl.textContent = origText; }, 2000);
      }
      return;
    }

    if (buttonEl) buttonEl.textContent = 'ZIP maken...';
    const zipBlob = createZipBlob(entries);
    const blobUrl = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${sanitizePathSegment(folderTitle, 'Ufora-map')}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);

    if (buttonEl) {
      buttonEl.disabled = false;
      buttonEl.textContent = origText;
    }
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

    const useCustomView =
      settings.contentViewsEnabled !== false &&
      (settings.contentViewMode === 'continuous' || settings.contentViewMode === 'explorer');

    if (!useCustomView) {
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

    const topBranch = markNativeContentSiblings(headerEl, true);
    document.documentElement.classList.add(ACTIVE_CLASS);

    if (topBranch && topBranch.parentNode === document.body) {
      if (hostEl.parentNode !== document.body || topBranch.nextSibling !== hostEl) {
        document.body.insertBefore(hostEl, topBranch.nextSibling);
      }
    }

    if (!tocData && !tocLoading) {
      fetchCourseToc().then(() => renderUi());
    }

    renderUi();
  }

  /* ==========================================================================
     Shadow DOM UI (zonder bovenbalk — zoekbalk & knoppen bovenaan linker menu)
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

        /* Gedeelde 2-koloms layout direct onder de blauwe Ufora-header */
        .workspace {
          display: grid;
          grid-template-columns: 276px minmax(0, 1fr);
          min-height: calc(100vh - 115px);
          background: #ffffff;
        }

        .sidebar {
          border-right: 1px solid #e2e8f0;
          background: #fafbfd;
          padding: 14px 12px 24px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .sidebar-controls {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding-bottom: 10px;
          border-bottom: 1px solid #e2e8f0;
        }

        .search-input {
          width: 100%;
          padding: 7px 10px;
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          font-size: 13px;
          background: #ffffff;
          color: #0f172a;
          outline: none;
        }
        .search-input:focus {
          border-color: #1e64c8;
          box-shadow: 0 0 0 3px rgba(30, 100, 200, 0.12);
        }

        .sidebar-btn-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px;
        }

        .btn {
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #1e293b;
          font-size: 12px;
          font-weight: 600;
          padding: 6px 8px;
          border-radius: 7px;
          cursor: pointer;
          text-align: center;
          white-space: nowrap;
        }
        .btn:hover { border-color: #1e64c8; color: #1e64c8; }
        .btn:disabled { opacity: 0.42; cursor: default; }

        .sidebar-title {
          font-size: 11px;
          font-weight: 750;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #64748b;
          padding: 0 6px;
        }

        .tree-node { margin-left: 0; }
        .tree-children {
          margin-left: 13px;
          border-left: 1.5px solid #e2e8f0;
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
          padding: 18px 28px 44px;
          min-width: 0;
        }

        /* ================================================================
           Doorlopend — Reddit-comment-thread stijl met verticale lijnen
           ================================================================ */
        .thread-node {
          margin-bottom: 14px;
        }
        .thread-node.is-sub {
          margin-top: 8px;
          margin-bottom: 6px;
        }
        .thread-node.flash > .thread-header {
          background: #e8f0fe;
          border-radius: 8px;
        }

        .thread-header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 5px 8px 5px 2px;
          border-radius: 7px;
          cursor: pointer;
          user-select: none;
          transition: background 0.12s ease;
        }
        .thread-header:hover {
          background: #f4f7fb;
        }

        .thread-toggle {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #475569;
          font-size: 12px;
          font-weight: 700;
          line-height: 1;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .thread-header:hover .thread-toggle {
          border-color: #1e64c8;
          color: #1e64c8;
        }

        .thread-title {
          font-weight: 700;
          font-size: 15px;
          color: #0f172a;
          letter-spacing: -0.01em;
        }
        .thread-node.is-sub > .thread-header .thread-title {
          font-size: 14px;
          font-weight: 650;
          color: #1e293b;
        }

        .thread-count {
          font-size: 12px;
          color: #64748b;
          font-weight: 500;
        }

        .zip-btn {
          border: 1px solid #d5dfec;
          background: #ffffff;
          color: #1e64c8;
          font-size: 11.5px;
          font-weight: 600;
          padding: 2px 8px;
          border-radius: 6px;
          cursor: pointer;
          flex-shrink: 0;
          transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
        }
        .zip-btn:hover {
          background: #1e64c8;
          border-color: #1e64c8;
          color: #ffffff;
        }
        .zip-btn:disabled {
          opacity: 0.6;
          cursor: default;
        }

        .thread-body {
          display: grid;
          grid-template-columns: 20px minmax(0, 1fr);
          gap: 8px;
          padding-left: 2px;
        }
        .thread-node.is-collapsed > .thread-body {
          display: none;
        }

        /* Klikbare verticale Reddit-lijn (klapt de hele tak in bij klik) */
        .thread-gutter {
          display: flex;
          justify-content: center;
          cursor: pointer;
          padding: 2px 0;
        }
        .thread-line {
          width: 2px;
          height: 100%;
          border-radius: 2px;
          background: #dce3ed;
          transition: background 0.14s ease, width 0.14s ease;
        }
        .thread-gutter:hover .thread-line {
          background: #1e64c8;
          width: 2.5px;
        }

        .thread-children {
          min-width: 0;
          padding: 2px 0 4px;
        }

        /* Topic-rijen */
        .topic-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 6px 8px;
          border-radius: 7px;
        }
        .topic-row:hover { background: #f4f7fb; }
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
          padding: 3px 9px;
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
          min-width: 42px;
          padding: 2px 6px;
          border-radius: 5px;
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
        .breadcrumbs-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 7px 12px;
          background: #f8fafc;
          border: 1px solid #e2e8f0;
          border-radius: 9px;
          margin-bottom: 14px;
        }
        .breadcrumbs {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 4px;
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
        <div id="workspace" class="workspace">
          <aside class="sidebar">
            <div class="sidebar-controls">
              <input id="contentSearch" class="search-input" type="search" placeholder="Zoek in inhoud..." />
              <div id="continuousBtnRow" class="sidebar-btn-row hidden">
                <button id="expandAllBtn" class="btn" type="button">Alles uitklappen</button>
                <button id="collapseAllBtn" class="btn" type="button">Alles inklappen</button>
              </div>
              <div id="explorerBtnRow" class="sidebar-btn-row hidden">
                <button id="expBackBtn" class="btn" type="button">← Terug</button>
                <button id="expUpBtn" class="btn" type="button">↑ Omhoog</button>
              </div>
            </div>
            <div id="sidebarTitle" class="sidebar-title">Mappen</div>
            <div id="sidebarTree"></div>
          </aside>
          <section id="contentPane" class="content-pane"></section>
        </div>
      </div>
    `;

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

    applyContentShadowTheme();
  }

  function renderUi() {
    if (!shadowRoot) return;
    applyContentShadowTheme();

    const mode = settings.contentViewMode || 'ufora';
    if (mode !== 'continuous' && mode !== 'explorer') return;

    shadowRoot.getElementById('continuousBtnRow').classList.toggle('hidden', mode !== 'continuous');
    shadowRoot.getElementById('explorerBtnRow').classList.toggle('hidden', mode !== 'explorer');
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
      for (const m of matches) {
        pane.appendChild(createTopicRow(m.topic, m.folderPath));
      }
      return;
    }

    if (modules.length === 0) {
      const box = document.createElement('div');
      box.className = 'state-box';
      box.textContent = 'Deze cursus bevat nog geen inhoud.';
      pane.appendChild(box);
      return;
    }

    const buildThreadNode = (mod, isSub = false) => {
      const modId = String(mod.ModuleId);
      const isCollapsed = collapsedCenterModules.has(modId);

      const node = document.createElement('div');
      node.className = 'thread-node' + (isSub ? ' is-sub' : '') + (isCollapsed ? ' is-collapsed' : '');
      node.dataset.modId = modId;

      const toggleCollapse = () => {
        if (collapsedCenterModules.has(modId)) collapsedCenterModules.delete(modId);
        else collapsedCenterModules.add(modId);
        renderUi();
      };

      const header = document.createElement('div');
      header.className = 'thread-header';
      header.addEventListener('click', toggleCollapse);

      const toggleBtn = document.createElement('span');
      toggleBtn.className = 'thread-toggle';
      toggleBtn.textContent = isCollapsed ? '+' : '−';

      const title = document.createElement('span');
      title.className = 'thread-title';
      title.textContent = mod.Title || 'Module';

      const totalCount = countItemsRecursive(mod);
      const countEl = document.createElement('span');
      countEl.className = 'thread-count';
      countEl.textContent = `· ${totalCount} ${totalCount === 1 ? 'item' : 'items'}`;

      header.append(toggleBtn, title, countEl);

      // Download (.zip) knop direct bij de '... items' aanduider als de module bestanden bevat
      if (countDownloadableInModule(mod) > 0) {
        const zipBtn = document.createElement('button');
        zipBtn.type = 'button';
        zipBtn.className = 'zip-btn';
        zipBtn.textContent = 'Download .zip';
        zipBtn.title = 'Download alle bestanden in dit onderwerp als ZIP-map';
        zipBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          downloadFolderAsZip(mod.Title || 'Onderwerp', mod.Modules || [], mod.Topics || [], zipBtn);
        });
        header.appendChild(zipBtn);
      }

      // Reddit-stijl body: klikbare verticale streep links + inhoud rechts
      const body = document.createElement('div');
      body.className = 'thread-body';

      const gutter = document.createElement('div');
      gutter.className = 'thread-gutter';
      gutter.title = 'Klik om deze sectie in te klappen';
      gutter.addEventListener('click', toggleCollapse);
      const line = document.createElement('div');
      line.className = 'thread-line';
      gutter.appendChild(line);

      const children = document.createElement('div');
      children.className = 'thread-children';

      const topics = Array.isArray(mod.Topics) ? mod.Topics : [];
      for (const topic of topics) {
        children.appendChild(createTopicRow(topic));
      }

      const subMods = Array.isArray(mod.Modules) ? mod.Modules : [];
      for (const sub of subMods) {
        children.appendChild(buildThreadNode(sub, true));
      }

      if (topics.length === 0 && subMods.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'padding:6px 8px;color:#94a3b8;font-size:13px;';
        empty.textContent = 'Geen items in deze map.';
        children.appendChild(empty);
      }

      body.append(gutter, children);
      node.append(header, body);
      return node;
    };

    for (const mod of modules) {
      pane.appendChild(buildThreadNode(mod, false));
    }
  }

  function renderExplorerPane(pane, modules) {
    pane.textContent = '';

    // Broodkruimelpad + knop om huidige map als .zip te downloaden
    const { module: currentMod, crumbs } = findModuleByPath(modules, explorerCurrentPath);
    const bcBar = document.createElement('div');
    bcBar.className = 'breadcrumbs-bar';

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
    bcBar.appendChild(bc);

    const subFolders = currentMod ? currentMod.Modules || [] : modules;
    const files = currentMod ? currentMod.Topics || [] : [];

    const hasAnyDownloadableHere =
      files.some((t) => getFileMeta(t).downloadable) ||
      subFolders.some((m) => countDownloadableInModule(m) > 0);

    if (hasAnyDownloadableHere) {
      const dlFolderBtn = document.createElement('button');
      dlFolderBtn.type = 'button';
      dlFolderBtn.className = 'zip-btn';
      dlFolderBtn.textContent = 'Download map (.zip)';
      dlFolderBtn.addEventListener('click', () => {
        const zipTitle = currentMod ? currentMod.Title || 'Map' : document.title.split('-')[0].trim() || 'Cursusinhoud';
        downloadFolderAsZip(zipTitle, subFolders, files, dlFolderBtn);
      });
      bcBar.appendChild(dlFolderBtn);
    }

    pane.appendChild(bcBar);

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
      if (countDownloadableInModule(folder) > 0) {
        const zipBtn = document.createElement('button');
        zipBtn.type = 'button';
        zipBtn.className = 'zip-btn';
        zipBtn.style.marginRight = '6px';
        zipBtn.textContent = 'Download .zip';
        zipBtn.title = 'Download deze map inclusief submappen als ZIP';
        zipBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          downloadFolderAsZip(folder.Title || 'Map', folder.Modules || [], folder.Topics || [], zipBtn);
        });
        tdAct.appendChild(zipBtn);
      }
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
          theme: data.settings?.theme || 'light',
          accentColor: data.settings?.accentColor || '#1e64c8',
        };

        // Haal TOC altijd op om download-bestandsnamen te registreren (en voor de nieuwe weergaves)
        fetchCourseToc().then(() => {
          if (isContentHome) {
            renderUi();
            applyContentShadowTheme();
          }
        });

        if (isContentHome) {
          ensureHostMounted();
          applyContentShadowTheme();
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
        if (s.theme) settings.theme = s.theme;
        if (s.accentColor) settings.accentColor = s.accentColor;
        if (isContentHome) {
          ensureHostMounted();
          applyContentShadowTheme();
        }
      });
    } catch {
      // Negeer
    }
  }

  init();
})();
