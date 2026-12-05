import { getCandidateIcalUrls } from './lib/url-utils.js';
import { parseIcs } from './lib/ics-parser.js';
import { fetchUforaCalendarEvents, normalizeUforaRawEvents } from './lib/ufora-api.js';

const DEFAULT_SETTINGS = {
  showWeekend: 'auto',        // 'auto' | 'always' | 'never'
  theme: 'light',             // 'light' | 'dark' | 'system' (standaard licht zoals Ufora)
  showCourseCode: false,
  includeUfora: true,         // Toon ook deadlines & items uit de eigen Ufora-agenda
  highlightActiveNav: true,   // Onderstreep actieve pagina in de blauwe Ufora-header
  pinNavbarEnabled: true,     // Vastmaken van Ufora-tools / Overige tools aan blauwe header
  courseSwitcherEnabled: true,// Hover op UGent-logo / vaknaam toont snelle vakkenlijst + Home
  homeSplitTabs: true,        // Scheid Vakken en Aankondigingen in de blauwe header op de homepagina
  homeDefaultTab: 'courses',  // 'courses' | 'announcements' (standaard startpagina bij gesplitste homepagina)
  homeMergeDropdowns: true,   // Voeg de 2 uitklapmenu's (Ufora & UGent) op de homepagina samen tot "Andere"
  homeHideDropdowns: true,    // Verberg overbodige uitklapmenu's op de homepagina
  homeFixFooter: true,        // Vervang de homepagina-footer door 1 strakke blauwe footer zonder scrollbar
  courseHomeLinkEnabled: true,// Vervang 'Ufora' in vak-header door 'Home' (verwijst naar vak-homepagina)
  renameDownloads: true,      // Bestanden op Inhoud-pagina downloaden met Ufora-weergavenaam
  contentViewsEnabled: true,  // Extra weergaves (Doorlopend & Bestandsbeheer) op Inhoud-pagina
  contentViewMode: 'ufora',   // 'ufora' | 'continuous' | 'explorer'
};

const STORAGE_KEYS = [
  'icalUrl',
  'enabled',
  'cachedIcs',
  'cachedAt',
  'cachedUforaEvents',
  'uforaCachedAt',
  'demoMode',
  'settings',
  'pinnedNavbarTools',
  'pinnedHomeTools',
  'hiddenHomeHeaderItems',
  'hiddenCourseHeaderItems',
  'discoveredTools',
  'discoveredHeaderItems',
  'topicDownloadNames',
];

const TIMEEDIT_CONNECT_URL = 'https://cloud.timeedit.net/ugent/web/student/ri1Q4.html';

// In-memory cache voor snelle synchrone bestandsnaam-hernoeming in onDeterminingFilename
let topicNameMapCache = {}; // { "topic:123": { title, ext }, "path:/content/...": { title, ext } }
let renameDownloadsEnabledCache = true;

async function loadDownloadRenameCache() {
  try {
    const data = await chrome.storage.local.get(['topicDownloadNames', 'settings']);
    if (data.topicDownloadNames && typeof data.topicDownloadNames === 'object') {
      topicNameMapCache = data.topicDownloadNames;
    }
    renameDownloadsEnabledCache = data.settings?.renameDownloads !== false;
  } catch {
    // Negeer
  }
}

loadDownloadRenameCache();

if (chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.settings?.newValue) {
      renameDownloadsEnabledCache = changes.settings.newValue.renameDownloads !== false;
    }
    if (changes.topicDownloadNames?.newValue) {
      topicNameMapCache = changes.topicDownloadNames.newValue;
    }
  });
}

function sanitizeFilenameBase(name) {
  if (!name || typeof name !== 'string') return '';
  return name
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 140)
    .trim();
}

function extractExtension(filenameOrPath) {
  if (!filenameOrPath || typeof filenameOrPath !== 'string') return '';
  const clean = filenameOrPath.split('?')[0].split('#')[0];
  const base = clean.split('/').pop().split('\\').pop() || '';
  if (!base || /^DirectFileTopicDownload$/i.test(base)) return '';
  const m = /(\.[a-z0-9]{1,8})$/i.exec(base);
  return m ? m[1].toLowerCase() : '';
}

function buildRenamedFilename(displayTitle, fallbackFilename, fallbackUrl) {
  const cleanTitle = sanitizeFilenameBase(displayTitle);
  if (!cleanTitle) return null;

  const ext =
    extractExtension(fallbackFilename) ||
    extractExtension(fallbackUrl) ||
    '';

  if (ext && cleanTitle.toLowerCase().endsWith(ext.toLowerCase())) {
    return cleanTitle;
  }
  return cleanTitle + ext;
}

function lookupDownloadEntry(downloadUrl) {
  if (!downloadUrl) return null;
  try {
    const u = new URL(downloadUrl);
    if (u.hostname !== 'ufora.ugent.be') return null;

    // 1. DirectFileTopicDownload URL bevat exact topicId
    const topicMatch = /\/topics\/files\/download\/(\d+)\//i.exec(u.pathname);
    if (topicMatch && topicNameMapCache[`topic:${topicMatch[1]}`]) {
      return topicNameMapCache[`topic:${topicMatch[1]}`];
    }

    // 2. Directe /content/enforced/... URL match
    const decodedPath = decodeURIComponent(u.pathname).toLowerCase();
    if (topicNameMapCache[`path:${decodedPath}`]) {
      return topicNameMapCache[`path:${decodedPath}`];
    }
    if (topicNameMapCache[`path:${u.pathname.toLowerCase()}`]) {
      return topicNameMapCache[`path:${u.pathname.toLowerCase()}`];
    }
  } catch {
    // Negeer
  }
  return null;
}

if (chrome.downloads?.onDeterminingFilename) {
  chrome.downloads.onDeterminingFilename.addListener((downloadItem, suggest) => {
    if (!renameDownloadsEnabledCache) return;

    const entry =
      lookupDownloadEntry(downloadItem.url) ||
      lookupDownloadEntry(downloadItem.finalUrl);

    if (!entry || !entry.title) return;

    const suggestedName = buildRenamedFilename(
      entry.title,
      downloadItem.filename,
      entry.url || downloadItem.url
    );

    if (suggestedName) {
      suggest({
        filename: suggestedName,
        conflictAction: 'uniquify',
      });
    }
  });
}

async function registerContentTopics(topics) {
  if (!Array.isArray(topics) || topics.length === 0) return;

  // Begrens cachegrootte op 1500 entries zodat storage altijd vlot blijft
  const keys = Object.keys(topicNameMapCache);
  if (keys.length > 1500) {
    topicNameMapCache = {};
  }

  for (const t of topics) {
    const title = (t?.title || '').trim();
    if (!title) continue;
    const entry = { title, url: t.url || '' };
    if (t.topicId) {
      topicNameMapCache[`topic:${t.topicId}`] = entry;
    }
    if (t.url) {
      try {
        const u = new URL(t.url, 'https://ufora.ugent.be');
        topicNameMapCache[`path:${u.pathname.toLowerCase()}`] = entry;
        topicNameMapCache[`path:${decodeURIComponent(u.pathname).toLowerCase()}`] = entry;
      } catch {
        // Negeer
      }
    }
  }

  await chrome.storage.local.set({ topicDownloadNames: topicNameMapCache });
}

// Houdt de achtergrond-koppelsessie bij (sluit tabblad automatisch na koppeling)
let autoConnectSession = null; // { windowId, tabId, originTabId, startedAt }
let autoConnectFallbackTimer = null;

function clearAutoConnectTimer() {
  if (autoConnectFallbackTimer) {
    clearTimeout(autoConnectFallbackTimer);
    autoConnectFallbackTimer = null;
  }
}

async function setAutoConnectStatus(statusText) {
  await chrome.storage.local.set({ autoConnectStatus: statusText || '' });
}

function scheduleLoginFallback(tabId) {
  clearAutoConnectTimer();
  // Geef de automatische Microsoft SSO-keten 7 seconden op de achtergrond.
  // Enkel als er daarna nog invoer nodig is (bv. wachtwoord/2FA of menu-keuze),
  // brengen we het tabblad naar voren.
  autoConnectFallbackTimer = setTimeout(async () => {
    const session = await getActiveAutoConnectSession();
    if (!session || session.tabId !== tabId) return;
    try {
      await chrome.tabs.update(tabId, { active: true });
      await setAutoConnectStatus(
        'Log eenmalig in op het geopende TimeEdit-tabblad — daarna gaat alles vanzelf!'
      );
    } catch {
      // Tabblad werd al gesloten
    }
  }, 7000);
}

async function getState() {
  const data = await chrome.storage.local.get(STORAGE_KEYS);
  return {
    icalUrl: data.icalUrl || null,
    enabled: data.enabled !== false,
    cachedIcs: data.cachedIcs || null,
    cachedAt: data.cachedAt || null,
    cachedUforaEvents: Array.isArray(data.cachedUforaEvents) ? data.cachedUforaEvents : [],
    uforaCachedAt: data.uforaCachedAt || null,
    demoMode: Boolean(data.demoMode),
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    pinnedNavbarTools: Array.isArray(data.pinnedNavbarTools) ? data.pinnedNavbarTools : [],
    pinnedHomeTools: Array.isArray(data.pinnedHomeTools) ? data.pinnedHomeTools : [],
    hiddenHomeHeaderItems: Array.isArray(data.hiddenHomeHeaderItems) ? data.hiddenHomeHeaderItems : [],
    hiddenCourseHeaderItems: Array.isArray(data.hiddenCourseHeaderItems) ? data.hiddenCourseHeaderItems : [],
    discoveredTools: data.discoveredTools || { uforaTools: [], otherTools: [], homeTools: [] },
    discoveredHeaderItems: data.discoveredHeaderItems || { home: [], course: [] },
  };
}

async function fetchValidIcs(rawUrl) {
  const candidates = getCandidateIcalUrls(rawUrl);
  if (candidates.length === 0) {
    throw new Error('Ongeldige link. Plak een geldige TimeEdit of iCal-URL (https://... of webcal://...).');
  }

  let lastError = null;

  for (const url of candidates) {
    try {
      const response = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'include',
        headers: {
          Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1',
        },
      });

      if (!response.ok) {
        lastError = `Server antwoordde met foutcode ${response.status}.`;
        continue;
      }

      const text = await response.text();
      if (text && text.includes('BEGIN:VCALENDAR')) {
        // Test of de ICS daadwerkelijk parsebaar is en bereken het datumbereik
        const events = parseIcs(text);
        let dateRange = '';
        if (events.length > 0) {
          const months = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
          const fmt = (d) => `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
          dateRange = `${fmt(events[0].start)} t.e.m. ${fmt(events[events.length - 1].start)}`;
        }
        return {
          finalUrl: url,
          icsText: text,
          eventCount: events.length,
          dateRange,
        };
      }

      // Als we een HTML-loginpagina terugkregen, geef een duidelijke hint
      if (/<html/i.test(text)) {
        lastError =
          'Deze link geeft een webpagina terug in plaats van een kalenderbestand (.ics). Gebruik de knop "Abonneren" in Oasis of TimeEdit om je iCal-link te kopiëren.';
      } else {
        lastError = 'De link bevat geen geldige iCalendar-gegevens (BEGIN:VCALENDAR niet gevonden).';
      }
    } catch (err) {
      lastError =
        'Kon het rooster niet ophalen. Controleer je internetverbinding en of de link juist is.';
    }
  }

  throw new Error(lastError || 'Kon het rooster niet ophalen via deze link.');
}

async function openScheduleTab(fromUrl = null) {
  const baseUrl = chrome.runtime.getURL('schedule.html');
  try {
    // Geef voorrang aan een reeds geopend Ufora Agenda-tabblad
    const uforaCalTabs = await chrome.tabs.query({
      url: ['https://ufora.ugent.be/d2l/le/calendar*', 'https://ufora.ugent.be/d2l/le/Calendar*'],
    });
    if (uforaCalTabs.length > 0 && uforaCalTabs[0].id) {
      await chrome.tabs.update(uforaCalTabs[0].id, { active: true });
      if (uforaCalTabs[0].windowId) {
        await chrome.windows.update(uforaCalTabs[0].windowId, { focused: true });
      }
      return;
    }

    const existingTabs = await chrome.tabs.query({ url: `${baseUrl}*` });
    if (existingTabs.length > 0 && existingTabs[0].id) {
      await chrome.tabs.update(existingTabs[0].id, { active: true });
      if (existingTabs[0].windowId) {
        await chrome.windows.update(existingTabs[0].windowId, { focused: true });
      }
      return;
    }
  } catch {
    // Fallback naar nieuw tabblad
  }

  const targetUrl = fromUrl
    ? `${baseUrl}?from=${encodeURIComponent(fromUrl)}`
    : baseUrl;
  await chrome.tabs.create({ url: targetUrl });
}

async function startAutoConnect(originTabId = null) {
  const targetUrl = TIMEEDIT_CONNECT_URL;

  // Sluit een eventueel eerder nog open koppeltabblad
  if (autoConnectSession?.tabId) {
    try {
      await chrome.tabs.remove(autoConnectSession.tabId);
    } catch {
      // Tabblad was al gesloten
    }
  }

  // Open eerst stil op de achtergrond (als Microsoft SSO al actief is via Ufora,
  // hoeft de gebruiker het TimeEdit-tabblad niet eens te zien!)
  const tab = await chrome.tabs.create({
    url: targetUrl,
    active: false,
  });

  autoConnectSession = {
    windowId: tab?.windowId || null,
    tabId: tab?.id || null,
    originTabId: originTabId || null,
    source: 'timeedit',
    startedAt: Date.now(),
  };

  await chrome.storage.local.set({
    autoConnectSession,
    autoConnectActive: true,
    autoConnectStatus: 'Bezig met koppelen...',
  });

  if (tab?.id) {
    scheduleLoginFallback(tab.id);
  }

  return autoConnectSession;
}

async function getActiveAutoConnectSession() {
  if (!autoConnectSession) {
    const data = await chrome.storage.local.get(['autoConnectSession']);
    autoConnectSession = data.autoConnectSession || null;
  }
  if (!autoConnectSession) return null;
  // Vervalt automatisch na 10 minuten
  if (Date.now() - autoConnectSession.startedAt > 10 * 60 * 1000) {
    autoConnectSession = null;
    clearAutoConnectTimer();
    await chrome.storage.local.remove(['autoConnectSession', 'autoConnectStatus', 'autoConnectActive']);
    return null;
  }
  return autoConnectSession;
}

async function closeAutoConnectTab() {
  const session = await getActiveAutoConnectSession();
  clearAutoConnectTimer();
  autoConnectSession = null;
  await chrome.storage.local.remove(['autoConnectSession', 'autoConnectStatus', 'autoConnectActive']);
  if (session?.tabId) {
    setTimeout(async () => {
      try {
        await chrome.tabs.remove(session.tabId);
      } catch {
        // Al gesloten
      }
      if (session.originTabId) {
        try {
          await chrome.tabs.update(session.originTabId, { active: true });
        } catch {
          // Oorspronkelijk tabblad niet meer open
        }
      }
    }, 500);
  }
}

if (chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((closedTabId) => {
    if (autoConnectSession && autoConnectSession.tabId === closedTabId) {
      clearAutoConnectTimer();
      autoConnectSession = null;
      chrome.storage.local.remove(['autoConnectSession', 'autoConnectStatus', 'autoConnectActive']);
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_STATE': {
          const state = await getState();
          sendResponse({ ok: true, state });
          break;
        }

        case 'START_AUTO_CONNECT': {
          const session = await startAutoConnect(sender?.tab?.id || null);
          sendResponse({ ok: true, session });
          break;
        }

        case 'CHECK_AUTO_CONNECT_TAB': {
          const session = await getActiveAutoConnectSession();
          const tabId = sender?.tab?.id;
          const isAutoConnect = Boolean(session && session.tabId && tabId === session.tabId);
          sendResponse({ ok: true, isAutoConnect, source: session?.source || null });
          break;
        }

        case 'AUTO_CONNECT_PROGRESS': {
          const session = await getActiveAutoConnectSession();
          if (session && sender?.tab?.id === session.tabId) {
            if (message.status) {
              await setAutoConnectStatus(message.status);
            }
            if (message.needsUserAction) {
              clearAutoConnectTimer();
              try {
                await chrome.tabs.update(session.tabId, { active: true });
              } catch {
                // Negeer
              }
            } else {
              // Verleng de timeout terwijl TimeEdit stappen aan het uitvoeren is
              scheduleLoginFallback(session.tabId);
            }
          }
          sendResponse({ ok: true });
          break;
        }

        case 'SAVE_ICAL_URL': {
          const result = await fetchValidIcs(message.url);
          const cachedAt = Date.now();
          await chrome.storage.local.set({
            icalUrl: result.finalUrl,
            cachedIcs: result.icsText,
            cachedAt,
            demoMode: false,
            enabled: true,
          });
          if (message.fromAutoConnect) {
            await closeAutoConnectTab();
          }
          sendResponse({
            ok: true,
            finalUrl: result.finalUrl,
            icsText: result.icsText,
            eventCount: result.eventCount,
            dateRange: result.dateRange || '',
            cachedAt,
          });
          break;
        }

        case 'REFRESH_ICS': {
          const state = await getState();
          const urlToFetch = message.url || state.icalUrl;
          if (!urlToFetch) {
            sendResponse({ ok: false, error: 'Nog geen TimeEdit-link gekoppeld.' });
            break;
          }
          const result = await fetchValidIcs(urlToFetch);
          const cachedAt = Date.now();
          await chrome.storage.local.set({
            icalUrl: result.finalUrl,
            cachedIcs: result.icsText,
            cachedAt,
          });
          sendResponse({
            ok: true,
            finalUrl: result.finalUrl,
            icsText: result.icsText,
            eventCount: result.eventCount,
            dateRange: result.dateRange || '',
            cachedAt,
          });
          break;
        }

        case 'REFRESH_UFORA': {
          const uforaResult = await fetchUforaCalendarEvents();
          if (uforaResult.ok) {
            await chrome.storage.local.set({
              cachedUforaEvents: uforaResult.events,
              uforaCachedAt: uforaResult.fetchedAt,
            });
          }
          sendResponse(uforaResult);
          break;
        }

        case 'STORE_RAW_UFORA_EVENTS': {
          const normalized = normalizeUforaRawEvents(
            message.rawItems || [],
            message.orgUnitNameMap || {}
          );
          const fetchedAt = Date.now();
          await chrome.storage.local.set({
            cachedUforaEvents: normalized,
            uforaCachedAt: fetchedAt,
          });
          sendResponse({
            ok: true,
            events: normalized,
            fetchedAt,
          });
          break;
        }

        case 'DISCONNECT_ICAL': {
          await chrome.storage.local.set({
            icalUrl: null,
            cachedIcs: null,
            cachedAt: null,
            demoMode: false,
          });
          sendResponse({ ok: true });
          break;
        }

        case 'SET_DEMO_MODE': {
          await chrome.storage.local.set({
            demoMode: Boolean(message.demoMode),
          });
          sendResponse({ ok: true });
          break;
        }

        case 'REGISTER_CONTENT_TOPICS': {
          await registerContentTopics(message.topics || []);
          sendResponse({ ok: true });
          break;
        }

        case 'DOWNLOAD_UFORA_FILE': {
          const url = message.url;
          const title = message.title || '';
          const topicId = message.topicId || null;
          if (!url) {
            sendResponse({ ok: false, error: 'Geen download-URL opgegeven.' });
            break;
          }
          if (title) {
            await registerContentTopics([{ topicId, url, title }]);
          }
          const state = await getState();
          const downloadOpts = { url };
          if (state.settings?.renameDownloads !== false && title) {
            const fname = buildRenamedFilename(title, '', message.fileUrl || url);
            if (fname && extractExtension(fname)) {
              downloadOpts.filename = fname;
              downloadOpts.conflictAction = 'uniquify';
            }
          }
          await chrome.downloads.download(downloadOpts);
          sendResponse({ ok: true });
          break;
        }

        case 'UPDATE_PINNED_TOOLS': {
          const list = Array.isArray(message.pinnedNavbarTools)
            ? [...new Set(message.pinnedNavbarTools.map((t) => String(t).trim()).filter(Boolean))]
            : [];
          await chrome.storage.local.set({ pinnedNavbarTools: list });
          sendResponse({ ok: true, pinnedNavbarTools: list });
          break;
        }

        case 'UPDATE_PINNED_HOME_TOOLS': {
          const list = Array.isArray(message.pinnedHomeTools)
            ? [...new Set(message.pinnedHomeTools.map((t) => String(t).trim()).filter(Boolean))]
            : [];
          await chrome.storage.local.set({ pinnedHomeTools: list });
          sendResponse({ ok: true, pinnedHomeTools: list });
          break;
        }

        case 'UPDATE_HIDDEN_HEADER_ITEMS': {
          const updates = {};
          if (Array.isArray(message.hiddenHomeHeaderItems)) {
            updates.hiddenHomeHeaderItems = [
              ...new Set(message.hiddenHomeHeaderItems.map((t) => String(t).trim()).filter(Boolean)),
            ];
          }
          if (Array.isArray(message.hiddenCourseHeaderItems)) {
            updates.hiddenCourseHeaderItems = [
              ...new Set(message.hiddenCourseHeaderItems.map((t) => String(t).trim()).filter(Boolean)),
            ];
          }
          await chrome.storage.local.set(updates);
          sendResponse({ ok: true, ...updates });
          break;
        }

        case 'UPDATE_SETTINGS': {
          const state = await getState();
          const updates = {};
          if (typeof message.enabled === 'boolean') {
            updates.enabled = message.enabled;
          }
          if (message.settings && typeof message.settings === 'object') {
            updates.settings = { ...state.settings, ...message.settings };
          }
          await chrome.storage.local.set(updates);
          const nextState = await getState();
          sendResponse({ ok: true, state: nextState });
          break;
        }

        case 'OPEN_SCHEDULE': {
          await openScheduleTab(message.fromUrl || null);
          sendResponse({ ok: true });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'Onbekend bericht.' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true; // Houdt het antwoordkanaal open voor async sendResponse
});
