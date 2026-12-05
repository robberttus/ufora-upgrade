import { parseIcs, generateDemoEvents } from './lib/ics-parser.js';
import { getOriginPattern, isKnownHost, normalizeIcalUrl } from './lib/url-utils.js';
import { hydrateUforaEvents, generateDemoUforaEvents } from './lib/ufora-api.js';
import {
  DEFAULT_UFORA_TOOLS,
  DEFAULT_HOME_HEADER_ITEMS,
  DEFAULT_COURSE_HEADER_ITEMS,
  mergeToolLists,
} from './lib/ufora-tools.js';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minuten stille verversing

const IS_EMBEDDED =
  new URLSearchParams(window.location.search).get('embedded') === '1' &&
  window.parent !== window;

const HOUR_HEIGHT = IS_EMBEDDED ? 54 : 64;
const TIME_COL_WIDTH = IS_EMBEDDED ? 54 : 64;

const DAY_NAMES_SHORT = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
const DAY_NAMES_LONG = [
  'Maandag',
  'Dinsdag',
  'Woensdag',
  'Donderdag',
  'Vrijdag',
  'Zaterdag',
  'Zondag',
];
const MONTHS_SHORT = [
  'jan', 'feb', 'mrt', 'apr', 'mei', 'jun',
  'jul', 'aug', 'sep', 'okt', 'nov', 'dec',
];
const MONTHS_LONG = [
  'januari', 'februari', 'maart', 'april', 'mei', 'juni',
  'juli', 'augustus', 'september', 'oktober', 'november', 'december',
];

const appState = {
  icalUrl: null,
  enabled: true,
  demoMode: false,
  cachedAt: null,
  uforaCachedAt: null,
  settings: {
    showWeekend: 'auto',
    theme: 'light',
    showCourseCode: false,
    includeUfora: true,
    highlightActiveNav: true,
    pinNavbarEnabled: true,
    courseSwitcherEnabled: true,
    courseHomeLinkEnabled: true,
    homeSplitTabs: true,
    homeDefaultTab: 'courses',
    homeMergeDropdowns: true,
    homeHideDropdowns: true,
    homeFixFooter: true,
    renameDownloads: true,
    contentViewsEnabled: true,
    contentViewMode: 'ufora',
  },
  timeeditEvents: [],
  uforaEvents: [],
  events: [],
  pinnedNavbarTools: [],
  pinnedHomeTools: [],
  hiddenHomeHeaderItems: [],
  hiddenCourseHeaderItems: [],
  discoveredTools: { uforaTools: [], otherTools: [], homeTools: [] },
  discoveredHeaderItems: { home: [], course: [] },
  courseColorMap: new Map(),
  weekStart: getMonday(new Date()),
  viewMode: 'week', // 'week' | 'list'
  isRefreshing: false,
  nowTimer: null,
};

// DOM-elementen
const els = {
  backToUfora: document.getElementById('backToUfora'),
  demoBadge: document.getElementById('demoBadge'),
  navControls: document.getElementById('navControls'),
  prevWeekBtn: document.getElementById('prevWeekBtn'),
  todayBtn: document.getElementById('todayBtn'),
  nextWeekBtn: document.getElementById('nextWeekBtn'),
  dateRangeLabel: document.getElementById('dateRangeLabel'),
  weekNumberLabel: document.getElementById('weekNumberLabel'),
  viewToggle: document.getElementById('viewToggle'),
  viewWeekBtn: document.getElementById('viewWeekBtn'),
  viewListBtn: document.getElementById('viewListBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  settingsBtn: document.getElementById('settingsBtn'),

  demoBanner: document.getElementById('demoBanner'),
  demoConnectBtn: document.getElementById('demoConnectBtn'),
  errorBanner: document.getElementById('errorBanner'),
  errorBannerText: document.getElementById('errorBannerText'),
  retryFetchBtn: document.getElementById('retryFetchBtn'),
  dismissErrorBtn: document.getElementById('dismissErrorBtn'),

  onboardingView: document.getElementById('onboardingView'),
  autoConnectTimeEditBtn: document.getElementById('autoConnectTimeEditBtn'),
  autoConnectHint: document.getElementById('autoConnectHint'),
  onboardingForm: document.getElementById('onboardingForm'),
  onboardingUrlInput: document.getElementById('onboardingUrlInput'),
  onboardingSubmitBtn: document.getElementById('onboardingSubmitBtn'),
  onboardingError: document.getElementById('onboardingError'),
  tryDemoBtn: document.getElementById('tryDemoBtn'),
  onboardingNativeLink: document.getElementById('onboardingNativeLink'),

  weekView: document.getElementById('weekView'),
  weekDayHeaders: document.getElementById('weekDayHeaders'),
  allDayRow: document.getElementById('allDayRow'),
  weekGridScroll: document.getElementById('weekGridScroll'),
  weekGridBody: document.getElementById('weekGridBody'),
  emptyWeekOverlay: document.getElementById('emptyWeekOverlay'),
  jumpPrevNonEmptyBtn: document.getElementById('jumpPrevNonEmptyBtn'),
  jumpNextNonEmptyBtn: document.getElementById('jumpNextNonEmptyBtn'),

  listView: document.getElementById('listView'),
  statusFooter: document.getElementById('statusFooter'),
  syncStatusText: document.getElementById('syncStatusText'),
  footerNativeLink: document.getElementById('footerNativeLink'),

  // Event modal
  eventModal: document.getElementById('eventModal'),
  eventModalAccent: document.getElementById('eventModalAccent'),
  eventModalMeta: document.getElementById('eventModalMeta'),
  eventModalTitle: document.getElementById('eventModalTitle'),
  eventModalDate: document.getElementById('eventModalDate'),
  eventModalTime: document.getElementById('eventModalTime'),
  eventModalLocationRow: document.getElementById('eventModalLocationRow'),
  eventModalLocation: document.getElementById('eventModalLocation'),
  eventModalDescRow: document.getElementById('eventModalDescRow'),
  eventModalDescription: document.getElementById('eventModalDescription'),
  eventModalActions: document.getElementById('eventModalActions'),
  eventModalUforaLink: document.getElementById('eventModalUforaLink'),
  closeEventModalBtn: document.getElementById('closeEventModalBtn'),

  // Settings modal
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsModalBtn: document.getElementById('closeSettingsModalBtn'),
  settingsAutoTimeEditBtn: document.getElementById('settingsAutoTimeEditBtn'),
  settingsUrlForm: document.getElementById('settingsUrlForm'),
  settingsUrlInput: document.getElementById('settingsUrlInput'),
  settingsSaveUrlBtn: document.getElementById('settingsSaveUrlBtn'),
  settingsUrlStatus: document.getElementById('settingsUrlStatus'),
  settingsDemoBtn: document.getElementById('settingsDemoBtn'),
  settingsDisconnectBtn: document.getElementById('settingsDisconnectBtn'),
  settingEnabled: document.getElementById('settingEnabled'),
  settingIncludeUfora: document.getElementById('settingIncludeUfora'),
  settingShowCode: document.getElementById('settingShowCode'),
  settingWeekend: document.getElementById('settingWeekend'),
  settingTheme: document.getElementById('settingTheme'),
  settingHighlightActiveNav: document.getElementById('settingHighlightActiveNav'),
  settingCourseSwitcher: document.getElementById('settingCourseSwitcher'),
  settingCourseHomeLink: document.getElementById('settingCourseHomeLink'),
  settingHomeSplitTabs: document.getElementById('settingHomeSplitTabs'),
  settingHomeDefaultTab: document.getElementById('settingHomeDefaultTab'),
  settingHomeMergeDropdowns: document.getElementById('settingHomeMergeDropdowns'),
  settingHomeHideDropdowns: document.getElementById('settingHomeHideDropdowns'),
  settingHomeFixFooter: document.getElementById('settingHomeFixFooter'),
  settingRenameDownloads: document.getElementById('settingRenameDownloads'),
  settingContentViewMode: document.getElementById('settingContentViewMode'),
  settingPinNavbarEnabled: document.getElementById('settingPinNavbarEnabled'),
  settingsToolsContainer: document.getElementById('settingsToolsContainer'),
  settingsUforaToolsList: document.getElementById('settingsUforaToolsList'),
  settingsOtherToolsList: document.getElementById('settingsOtherToolsList'),
  settingsHomeToolsList: document.getElementById('settingsHomeToolsList'),
  settingsHomeHeaderItems: document.getElementById('settingsHomeHeaderItems'),
  settingsCourseHeaderItems: document.getElementById('settingsCourseHeaderItems'),
  settingsNativeLink: document.getElementById('settingsNativeLink'),
  settingsOpenTabLink: document.getElementById('settingsOpenTabLink'),
};

/* ==========================================================================
   Datum- & kleurhelpers
   ========================================================================== */

function getMonday(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function getIsoWeekNumber(date) {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  return Math.ceil(((tmp - yearStart) / 86400000 + 1) / 7);
}

function formatTime(date) {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function formatDuration(start, end) {
  const totalMin = Math.max(0, Math.round((end - start) / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0 && m > 0) return `${h}u ${m}m`;
  if (h > 0) return `${h}u`;
  return `${m} min`;
}

function rebuildMergedEvents() {
  const includeUfora = appState.settings.includeUfora !== false;
  const combined = includeUfora
    ? [...appState.timeeditEvents, ...appState.uforaEvents]
    : [...appState.timeeditEvents];
  combined.sort((a, b) => a.start.getTime() - b.start.getTime());
  appState.events = combined;
}

function rebuildCourseColors() {
  const uniqueKeys = [
    ...new Set(appState.timeeditEvents.map((ev) => ev.courseKey || 'default')),
  ].sort();
  appState.courseColorMap = new Map();
  uniqueKeys.forEach((key, idx) => {
    appState.courseColorMap.set(key, idx % 8);
  });
}

function getCourseColorIndex(courseKey) {
  const key = courseKey || 'default';
  if (appState.courseColorMap.has(key)) {
    return appState.courseColorMap.get(key);
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 8;
}

function formatSyncTime(ts) {
  if (!ts) return '';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'zojuist bijgewerkt';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min geleden bijgewerkt`;
  const d = new Date(ts);
  return `bijgewerkt om ${formatTime(d)}`;
}

function sendMessage(msg) {
  return new Promise((resolve) => {
    try {
      if (!chrome?.runtime?.id) {
        resolve({ ok: false, error: 'Extensie is vernieuwd. Herlaad deze pagina (F5).' });
        return;
      }
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(response || { ok: false, error: 'Geen antwoord van extensie.' });
        }
      });
    } catch {
      resolve({ ok: false, error: 'Extensie is vernieuwd. Herlaad deze pagina (F5).' });
    }
  });
}

/* ==========================================================================
   Thema & Query-parameters (Terug naar Ufora / Originele agenda)
   ========================================================================== */

function applyTheme(themePref) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  // Standaard altijd licht thema (ook voor eerdere 'auto'-instelling) zodat het bij Ufora past
  let resolved = 'light';
  if (themePref === 'dark') {
    resolved = 'dark';
  } else if (themePref === 'system') {
    resolved = prefersDark ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', resolved);
}

function reportEmbeddedHeight() {
  if (!IS_EMBEDDED) return;
  requestAnimationFrame(() => {
    const topbarH = document.querySelector('.topbar')?.offsetHeight || 0;
    const demoH = els.demoBanner.classList.contains('hidden') ? 0 : els.demoBanner.offsetHeight;
    const errH = els.errorBanner.classList.contains('hidden') ? 0 : els.errorBanner.offsetHeight;
    const footerH = els.statusFooter.classList.contains('hidden') ? 0 : els.statusFooter.offsetHeight;

    let mainH = 0;
    if (!els.onboardingView.classList.contains('hidden')) {
      mainH = els.onboardingView.scrollHeight;
    } else if (!els.weekView.classList.contains('hidden')) {
      const hdrH = els.weekDayHeaders.offsetHeight || 0;
      const allDayH = els.allDayRow.classList.contains('hidden') ? 0 : els.allDayRow.offsetHeight;
      const gridH = els.weekGridBody.offsetHeight || 0;
      mainH = hdrH + allDayH + gridH;
    } else if (!els.listView.classList.contains('hidden')) {
      mainH = els.listView.scrollHeight;
    }

    let total = topbarH + demoH + errH + mainH + footerH + 4;

    // Zorg dat open modals nooit onderaan afgeknipt worden
    if (!els.settingsModal.classList.contains('hidden') || !els.eventModal.classList.contains('hidden')) {
      const openCard = document.querySelector('.modal-backdrop:not(.hidden) .modal-card');
      if (openCard) {
        total = Math.max(total, openCard.offsetHeight + 120);
      }
    }

    window.parent.postMessage({ type: 'UFORA_PLUS_HEIGHT', height: Math.ceil(total) }, '*');
  });
}

function setupNavigationLinks() {
  const params = new URLSearchParams(window.location.search);

  if (IS_EMBEDDED) {
    document.documentElement.classList.add('is-embedded');
    document.body.classList.add('is-embedded');
    els.settingsOpenTabLink.classList.remove('hidden');

    const showNativeInParent = (e) => {
      e.preventDefault();
      closeSettingsModal();
      window.parent.postMessage({ type: 'UFORA_PLUS_SHOW_NATIVE' }, 'https://ufora.ugent.be');
    };

    els.onboardingNativeLink.href = '#';
    els.footerNativeLink.href = '#';
    els.settingsNativeLink.href = '#';
    els.onboardingNativeLink.addEventListener('click', showNativeInParent);
    els.footerNativeLink.addEventListener('click', showNativeInParent);
    els.settingsNativeLink.addEventListener('click', showNativeInParent);
    return;
  }

  const fromParam = params.get('from');
  const nativeParam = params.get('native');

  if (fromParam) {
    try {
      const parsed = new URL(fromParam);
      if (parsed.hostname === 'ufora.ugent.be') {
        els.backToUfora.href = parsed.toString();
      }
    } catch {
      // Gebruik standaardwaarde
    }
  }

  let nativeHref = 'https://ufora.ugent.be/d2l/le/calendar/6606?ufora_native=1';
  if (nativeParam) {
    try {
      const parsed = new URL(nativeParam);
      if (parsed.hostname === 'ufora.ugent.be') {
        parsed.searchParams.set('ufora_native', '1');
        nativeHref = parsed.toString();
      }
    } catch {
      // Gebruik standaardwaarde
    }
  }

  els.onboardingNativeLink.href = nativeHref;
  els.footerNativeLink.href = nativeHref;
  els.settingsNativeLink.href = nativeHref;
}

/* ==========================================================================
   Overlappende lessen netjes naast elkaar positioneren
   ========================================================================== */

function layoutDayEvents(dayEvents) {
  if (dayEvents.length === 0) return [];

  const sorted = [...dayEvents].sort((a, b) => {
    const startDiff = a.start - b.start;
    if (startDiff !== 0) return startDiff;
    return b.end - a.end;
  });

  // Verdeel in overlappende clusters
  const clusters = [];
  let cluster = [];
  let clusterEnd = -Infinity;

  for (const ev of sorted) {
    const evStart = ev.start.getTime();
    const evEnd = ev.end.getTime();
    if (cluster.length === 0 || evStart < clusterEnd) {
      cluster.push(ev);
      clusterEnd = Math.max(clusterEnd, evEnd);
    } else {
      clusters.push(cluster);
      cluster = [ev];
      clusterEnd = evEnd;
    }
  }
  if (cluster.length > 0) clusters.push(cluster);

  const positioned = [];

  for (const group of clusters) {
    const colEnds = [];
    const items = [];

    for (const ev of group) {
      let col = 0;
      while (col < colEnds.length && colEnds[col] > ev.start.getTime()) {
        col++;
      }
      colEnds[col] = ev.end.getTime();
      items.push({ event: ev, col });
    }

    const totalCols = colEnds.length;
    for (const item of items) {
      // Kijk hoeveel kolommen naar rechts vrij zijn voor dit event
      let span = 1;
      for (let nextCol = item.col + 1; nextCol < totalCols; nextCol++) {
        const collides = items.some(
          (other) =>
            other.col === nextCol &&
            other.event.start < item.event.end &&
            other.event.end > item.event.start
        );
        if (collides) break;
        span++;
      }
      positioned.push({
        event: item.event,
        col: item.col,
        span,
        totalCols,
      });
    }
  }

  return positioned;
}

/* ==========================================================================
   Rendering
   ========================================================================== */

function getVisibleDayCount(weekEvents) {
  const pref = appState.settings.showWeekend;
  if (pref === 'always') return 7;
  if (pref === 'never') return 5;

  // 'auto': toon ma–vr, en breid uit naar 7 dagen als er weekendlessen zijn
  const hasWeekend = weekEvents.some((ev) => {
    const day = ev.start.getDay();
    return day === 0 || day === 6;
  });
  return hasWeekend ? 7 : 5;
}

function getEventsInWeek(weekStart, dayCount = 7) {
  const startMs = weekStart.getTime();
  const endMs = addDays(weekStart, dayCount).getTime();
  return appState.events.filter((ev) =>
    ev.isDeadline
      ? ev.start.getTime() >= startMs && ev.start.getTime() < endMs
      : ev.end.getTime() > startMs && ev.start.getTime() < endMs
  );
}

function findNearestNonEmptyWeeks(currentWeekStart) {
  const currentStartMs = currentWeekStart.getTime();
  const currentEndMs = addDays(currentWeekStart, 7).getTime();

  let prevWeek = null;
  let nextWeek = null;

  for (const ev of appState.events) {
    const t = ev.start.getTime();
    if (t < currentStartMs) {
      const m = getMonday(ev.start);
      if (!prevWeek || m > prevWeek) prevWeek = m;
    } else if (t >= currentEndMs) {
      const m = getMonday(ev.start);
      if (!nextWeek || m < nextWeek) nextWeek = m;
    }
  }

  return { prevWeek, nextWeek };
}

function getDisplayTitle(ev) {
  if (appState.settings.showCourseCode && ev.courseCode) {
    return `${ev.courseCode} · ${ev.title}`;
  }
  return ev.title;
}

function renderAll() {
  rebuildMergedEvents();
  rebuildCourseColors();
  const hasSchedule = Boolean(appState.icalUrl) || appState.demoMode;

  els.onboardingView.classList.toggle('hidden', hasSchedule);
  els.navControls.classList.toggle('hidden', !hasSchedule);
  els.viewToggle.classList.toggle('hidden', !hasSchedule);
  els.refreshBtn.classList.toggle('hidden', !appState.icalUrl);
  els.statusFooter.classList.toggle('hidden', !hasSchedule);

  els.demoBadge.classList.toggle('hidden', !appState.demoMode);
  els.demoBanner.classList.toggle('hidden', !appState.demoMode);

  if (!hasSchedule) {
    els.weekView.classList.add('hidden');
    els.listView.classList.add('hidden');
    reportEmbeddedHeight();
    return;
  }

  // Filter events voor deze week (volledige 7 dagen om weekend te detecteren)
  const allWeekEvents = getEventsInWeek(appState.weekStart, 7);
  const dayCount = getVisibleDayCount(allWeekEvents);
  const visibleEvents = getEventsInWeek(appState.weekStart, dayCount);

  // Update weeklabel in topbar
  const lastDay = addDays(appState.weekStart, dayCount - 1);
  const sameMonth = appState.weekStart.getMonth() === lastDay.getMonth();
  const sameYear = appState.weekStart.getFullYear() === lastDay.getFullYear();

  if (sameMonth) {
    els.dateRangeLabel.textContent = `${appState.weekStart.getDate()} – ${lastDay.getDate()} ${MONTHS_SHORT[lastDay.getMonth()]} ${lastDay.getFullYear()}`;
  } else if (sameYear) {
    els.dateRangeLabel.textContent = `${appState.weekStart.getDate()} ${MONTHS_SHORT[appState.weekStart.getMonth()]} – ${lastDay.getDate()} ${MONTHS_SHORT[lastDay.getMonth()]} ${lastDay.getFullYear()}`;
  } else {
    els.dateRangeLabel.textContent = `${appState.weekStart.getDate()} ${MONTHS_SHORT[appState.weekStart.getMonth()]} ${appState.weekStart.getFullYear()} – ${lastDay.getDate()} ${MONTHS_SHORT[lastDay.getMonth()]} ${lastDay.getFullYear()}`;
  }
  els.weekNumberLabel.textContent = `Week ${getIsoWeekNumber(appState.weekStart)}`;

  // Update weergaveknoppen
  els.viewWeekBtn.classList.toggle('active', appState.viewMode === 'week');
  els.viewWeekBtn.setAttribute('aria-selected', String(appState.viewMode === 'week'));
  els.viewListBtn.classList.toggle('active', appState.viewMode === 'list');
  els.viewListBtn.setAttribute('aria-selected', String(appState.viewMode === 'list'));

  if (appState.viewMode === 'week') {
    els.weekView.classList.remove('hidden');
    els.listView.classList.add('hidden');
    renderWeekView(dayCount, visibleEvents);
  } else {
    els.weekView.classList.add('hidden');
    els.listView.classList.remove('hidden');
    renderListView(dayCount, visibleEvents);
  }

  // Update footer
  const uforaCount = visibleEvents.filter((ev) => ev.source === 'ufora').length;
  const teCount = visibleEvents.length - uforaCount;
  const includeUfora = appState.settings.includeUfora !== false;
  const uforaSuffix =
    uforaCount > 0 ? `, ${uforaCount} Ufora-${uforaCount === 1 ? 'item' : 'items'}` : '';

  if (appState.demoMode) {
    els.syncStatusText.textContent = `Voorbeeldrooster · ${teCount} lessen${uforaSuffix} deze week`;
  } else {
    const latestSync = Math.max(appState.cachedAt || 0, appState.uforaCachedAt || 0) || null;
    const syncInfo = latestSync ? ` · ${formatSyncTime(latestSync)}` : '';
    const sourceLabel = includeUfora ? 'TimeEdit + Ufora' : 'TimeEdit';
    els.syncStatusText.textContent = `${sourceLabel} · ${teCount} lessen${uforaSuffix} deze week${syncInfo}`;
  }

  reportEmbeddedHeight();
}

function renderWeekView(dayCount, visibleEvents) {
  const today = new Date();
  const gridCols = `${TIME_COL_WIDTH}px repeat(${dayCount}, minmax(0, 1fr))`;

  // 1. Dagkoppen
  els.weekDayHeaders.style.gridTemplateColumns = gridCols;
  els.weekDayHeaders.textContent = '';

  const spacer = document.createElement('div');
  spacer.className = 'time-header-spacer';
  els.weekDayHeaders.appendChild(spacer);

  const days = [];
  for (let i = 0; i < dayCount; i++) {
    const d = addDays(appState.weekStart, i);
    days.push(d);

    const header = document.createElement('div');
    header.className = 'day-header' + (isSameDay(d, today) ? ' is-today' : '');

    const nameEl = document.createElement('span');
    nameEl.className = 'day-name';
    nameEl.textContent = DAY_NAMES_SHORT[i];

    const numEl = document.createElement('span');
    numEl.className = 'day-num';
    numEl.textContent = String(d.getDate());

    header.append(nameEl, numEl);
    els.weekDayHeaders.appendChild(header);
  }

  // 2. Bovenbalk voor Ufora-deadlines & hele-dag items (indien aanwezig)
  const topStripEvents = visibleEvents.filter((ev) => ev.allDay || ev.isDeadline);
  const timedEvents = visibleEvents.filter((ev) => !ev.allDay && !ev.isDeadline);

  if (topStripEvents.length > 0) {
    els.allDayRow.classList.remove('hidden');
    els.allDayRow.style.gridTemplateColumns = gridCols;
    els.allDayRow.textContent = '';

    const hasDeadlines = topStripEvents.some((ev) => ev.isDeadline);
    const hasAllDays = topStripEvents.some((ev) => ev.allDay);
    const label = document.createElement('div');
    label.className = 'allday-label';
    label.textContent =
      hasDeadlines && hasAllDays ? 'Ufora / dag' : hasDeadlines ? 'Ufora' : 'Hele dag';
    els.allDayRow.appendChild(label);

    for (let i = 0; i < dayCount; i++) {
      const dayStart = days[i];
      const dayEnd = addDays(dayStart, 1);
      const cell = document.createElement('div');
      cell.className = 'allday-cell';

      const dayTopItems = topStripEvents.filter((ev) =>
        ev.isDeadline
          ? isSameDay(ev.start, dayStart)
          : ev.start < dayEnd && ev.end > dayStart
      );

      for (const ev of dayTopItems) {
        const chip = document.createElement('div');
        if (ev.isDeadline) {
          chip.className = 'allday-chip is-ufora-deadline';
          const timeBadge = document.createElement('span');
          timeBadge.className = 'chip-time';
          timeBadge.textContent = ev.deadlineLabel || formatTime(ev.start);
          const titleSpan = document.createElement('span');
          titleSpan.className = 'chip-title';
          titleSpan.textContent = getDisplayTitle(ev);
          chip.append(timeBadge, titleSpan);
        } else if (ev.source === 'ufora') {
          chip.className = 'allday-chip is-ufora-event';
          const srcBadge = document.createElement('span');
          srcBadge.className = 'chip-time';
          srcBadge.textContent = 'Ufora';
          const titleSpan = document.createElement('span');
          titleSpan.className = 'chip-title';
          titleSpan.textContent = getDisplayTitle(ev);
          chip.append(srcBadge, titleSpan);
        } else {
          chip.className = `allday-chip color-${getCourseColorIndex(ev.courseKey)}`;
          const titleSpan = document.createElement('span');
          titleSpan.className = 'chip-title';
          titleSpan.textContent = getDisplayTitle(ev);
          chip.appendChild(titleSpan);
        }
        chip.title = ev.courseName ? `${ev.title} (${ev.courseName})` : ev.title;
        chip.addEventListener('click', () => openEventModal(ev));
        cell.appendChild(chip);
      }

      els.allDayRow.appendChild(cell);
    }
  } else {
    els.allDayRow.classList.add('hidden');
  }

  // 3. Bepaal uur-bereik (standaard 08:00 – 18:00, automatisch uitgebreid bij vroegere/latere lessen)
  let startHour = 8;
  let endHour = 18;
  for (const ev of timedEvents) {
    const sh = ev.start.getHours();
    const eh = ev.end.getHours() + (ev.end.getMinutes() > 0 ? 1 : 0);
    if (sh < startHour) startHour = Math.max(0, sh);
    if (eh > endHour) endHour = Math.min(24, eh);
  }

  const totalHours = endHour - startHour;
  const totalHeight = totalHours * HOUR_HEIGHT;

  // 4. Bouw het roostergrid
  els.weekGridBody.style.gridTemplateColumns = gridCols;
  els.weekGridBody.style.height = `${totalHeight}px`;
  els.weekGridBody.textContent = '';

  // Tijdskolom links
  const timeCol = document.createElement('div');
  timeCol.className = 'time-column';
  for (let h = startHour; h < endHour; h++) {
    if (h === startHour) continue; // Voorkom afgeknipt label bovenaan
    const lbl = document.createElement('div');
    lbl.className = 'time-slot-label';
    lbl.style.top = `${(h - startHour) * HOUR_HEIGHT}px`;
    lbl.textContent = `${String(h).padStart(2, '0')}:00`;
    timeCol.appendChild(lbl);
  }
  els.weekGridBody.appendChild(timeCol);

  // Dagkolommen
  for (let i = 0; i < dayCount; i++) {
    const d = days[i];
    const isToday = isSameDay(d, today);

    const col = document.createElement('div');
    col.className = 'day-column' + (isToday ? ' is-today' : '');
    col.dataset.dayIndex = String(i);

    // Uur- en halfuurlijnen
    for (let h = startHour; h < endHour; h++) {
      const top = (h - startHour) * HOUR_HEIGHT;
      if (h > startHour) {
        const line = document.createElement('div');
        line.className = 'hour-line';
        line.style.top = `${top}px`;
        col.appendChild(line);
      }
      const halfLine = document.createElement('div');
      halfLine.className = 'half-hour-line';
      halfLine.style.top = `${top + HOUR_HEIGHT / 2}px`;
      col.appendChild(halfLine);
    }

    // Lessen op deze dag
    const dayTimed = timedEvents.filter((ev) => isSameDay(ev.start, d));
    const laidOut = layoutDayEvents(dayTimed);

    for (const item of laidOut) {
      const ev = item.event;
      const startMin = (ev.start.getHours() - startHour) * 60 + ev.start.getMinutes();
      const endMin = isSameDay(ev.start, ev.end)
        ? (ev.end.getHours() - startHour) * 60 + ev.end.getMinutes()
        : (24 - startHour) * 60;
      const clampedStart = Math.max(0, startMin);
      const clampedEnd = Math.min(totalHours * 60, Math.max(clampedStart + 25, endMin));

      const topPx = (clampedStart / 60) * HOUR_HEIGHT + 1;
      const heightPx = Math.max(26, ((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT - 3);

      const widthPct = (item.span / item.totalCols) * 100;
      const leftPct = (item.col / item.totalCols) * 100;

      const card = document.createElement('div');
      const colorClass =
        ev.source === 'ufora' ? 'is-ufora' : `color-${getCourseColorIndex(ev.courseKey)}`;
      card.className = `event-card ${colorClass}` + (heightPx < 54 ? ' is-compact' : '');
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.style.top = `${topPx}px`;
      card.style.height = `${heightPx}px`;
      card.style.left = `calc(${leftPct}% + 3px)`;
      card.style.width = `calc(${widthPct}% - 6px)`;

      const topRow = document.createElement('div');
      topRow.className = 'event-top-row';

      const titleEl = document.createElement('div');
      titleEl.className = 'event-title';
      titleEl.textContent = getDisplayTitle(ev);
      topRow.appendChild(titleEl);

      if (ev.activityType && item.totalCols === 1) {
        const tagEl = document.createElement('span');
        tagEl.className = 'event-type-tag';
        tagEl.textContent = ev.activityType;
        topRow.appendChild(tagEl);
      }

      const timeEl = document.createElement('div');
      timeEl.className = 'event-time';
      timeEl.textContent = `${formatTime(ev.start)} – ${formatTime(ev.end)}`;

      card.append(topRow, timeEl);

      if (ev.location && heightPx >= 60) {
        const locEl = document.createElement('div');
        locEl.className = 'event-location';
        locEl.textContent = ev.location;
        card.appendChild(locEl);
      }

      card.addEventListener('click', () => openEventModal(ev));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openEventModal(ev);
        }
      });

      col.appendChild(card);
    }

    // Huidige-tijdlijn voor vandaag
    if (isToday) {
      const nowMin = (today.getHours() - startHour) * 60 + today.getMinutes();
      if (nowMin >= 0 && nowMin <= totalHours * 60) {
        const nowLine = document.createElement('div');
        nowLine.className = 'now-indicator';
        nowLine.style.top = `${(nowMin / 60) * HOUR_HEIGHT}px`;
        col.appendChild(nowLine);
      }
    }

    els.weekGridBody.appendChild(col);
  }

  // 5. Lege week-melding met slimme springknoppen
  if (visibleEvents.length === 0) {
    els.emptyWeekOverlay.classList.remove('hidden');
    const { prevWeek, nextWeek } = findNearestNonEmptyWeeks(appState.weekStart);
    els.jumpPrevNonEmptyBtn.classList.toggle('hidden', !prevWeek);
    els.jumpNextNonEmptyBtn.classList.toggle('hidden', !nextWeek);
    els.jumpPrevNonEmptyBtn.onclick = prevWeek
      ? () => { appState.weekStart = prevWeek; renderAll(); }
      : null;
    els.jumpNextNonEmptyBtn.onclick = nextWeek
      ? () => { appState.weekStart = nextWeek; renderAll(); }
      : null;
  } else {
    els.emptyWeekOverlay.classList.add('hidden');
  }
  // Synchroniseer scrollbar-breedte zodat dagkoppen exact boven kolommen uitlijnen
  requestAnimationFrame(() => {
    const sbWidth = Math.max(0, els.weekGridScroll.offsetWidth - els.weekGridScroll.clientWidth);
    els.weekDayHeaders.style.paddingRight = `${sbWidth}px`;
    els.allDayRow.style.paddingRight = `${sbWidth}px`;
  });
}

function renderListView(dayCount, visibleEvents) {
  els.listView.textContent = '';
  const container = document.createElement('div');
  container.className = 'list-container';
  const today = new Date();

  if (visibleEvents.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-week-card';
    empty.style.margin = '48px auto';

    const t = document.createElement('div');
    t.className = 'empty-week-title';
    t.textContent = 'Geen lessen deze week';

    const s = document.createElement('p');
    s.className = 'empty-week-sub';
    s.textContent = 'Er staan geen lessen of activiteiten in je rooster voor deze periode.';

    const actions = document.createElement('div');
    actions.className = 'empty-week-actions';
    const { prevWeek, nextWeek } = findNearestNonEmptyWeeks(appState.weekStart);

    if (prevWeek) {
      const btn = document.createElement('button');
      btn.className = 'btn-outline';
      btn.type = 'button';
      btn.textContent = '← Vorige week met lessen';
      btn.addEventListener('click', () => { appState.weekStart = prevWeek; renderAll(); });
      actions.appendChild(btn);
    }
    if (nextWeek) {
      const btn = document.createElement('button');
      btn.className = 'btn-primary';
      btn.type = 'button';
      btn.textContent = 'Volgende week met lessen →';
      btn.addEventListener('click', () => { appState.weekStart = nextWeek; renderAll(); });
      actions.appendChild(btn);
    }

    empty.append(t, s, actions);
    container.appendChild(empty);
    els.listView.appendChild(container);
    return;
  }

  for (let i = 0; i < dayCount; i++) {
    const d = addDays(appState.weekStart, i);
    const dNext = addDays(d, 1);
    const dayEvents = visibleEvents.filter((ev) =>
      ev.isDeadline
        ? isSameDay(ev.start, d)
        : ev.allDay
          ? ev.start < dNext && ev.end > d
          : isSameDay(ev.start, d)
    );
    if (dayEvents.length === 0) continue;

    const group = document.createElement('div');
    group.className = 'list-day-group';

    const header = document.createElement('div');
    header.className = 'list-day-header';

    const dateLabel = document.createElement('span');
    dateLabel.textContent = `${DAY_NAMES_LONG[i]} ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`;
    header.appendChild(dateLabel);

    if (isSameDay(d, today)) {
      const badge = document.createElement('span');
      badge.className = 'list-today-tag';
      badge.textContent = 'Vandaag';
      header.appendChild(badge);
    }

    group.appendChild(header);

    for (const ev of dayEvents) {
      const colorClass = ev.isDeadline
        ? 'is-ufora-deadline'
        : ev.source === 'ufora'
          ? 'is-ufora-event'
          : `color-${getCourseColorIndex(ev.courseKey)}`;
      const item = document.createElement('div');
      item.className = `list-item ${colorClass}`;
      item.tabIndex = 0;
      item.setAttribute('role', 'button');

      const timeEl = document.createElement('div');
      timeEl.className = 'list-time';
      timeEl.textContent = ev.isDeadline
        ? `Deadline ${ev.deadlineLabel || formatTime(ev.start)}`
        : ev.allDay
          ? 'Hele dag'
          : `${formatTime(ev.start)} – ${formatTime(ev.end)}`;

      const bar = document.createElement('div');
      bar.className = 'list-bar';

      const info = document.createElement('div');
      info.className = 'list-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'list-title-row';

      const titleEl = document.createElement('span');
      titleEl.className = 'list-title';
      titleEl.textContent = getDisplayTitle(ev);
      titleRow.appendChild(titleEl);

      if (ev.activityType) {
        const typeEl = document.createElement('span');
        typeEl.className = 'list-type';
        typeEl.textContent = ev.activityType;
        titleRow.appendChild(typeEl);
      }

      info.appendChild(titleRow);

      if (ev.location) {
        const locEl = document.createElement('div');
        locEl.className = 'list-location';
        locEl.textContent = ev.location;
        info.appendChild(locEl);
      }

      item.append(timeEl, bar, info);
      item.addEventListener('click', () => openEventModal(ev));
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openEventModal(ev);
        }
      });

      group.appendChild(item);
    }

    container.appendChild(group);
  }

  els.listView.appendChild(container);
}

/* ==========================================================================
   Modals (Lesdetails & Instellingen)
   ========================================================================== */

const COURSE_ACCENT_COLORS_LIGHT = [
  '#2563eb', '#0d9488', '#7c3aed', '#d97706',
  '#db2777', '#16a34a', '#0284c7', '#ea580c',
];
const COURSE_ACCENT_COLORS_DARK = [
  '#60a5fa', '#2dd4bf', '#a78bfa', '#fbbf24',
  '#f472b6', '#4ade80', '#38bdf8', '#fb923c',
];

function openEventModal(ev) {
  const isUfora = ev.source === 'ufora';
  const dayIdx = (ev.start.getDay() + 6) % 7;
  const dateText = `${DAY_NAMES_LONG[dayIdx]} ${ev.start.getDate()} ${MONTHS_LONG[ev.start.getMonth()]} ${ev.start.getFullYear()}`;
  const timeText = ev.isDeadline
    ? `Deadline om ${ev.deadlineLabel || formatTime(ev.start)}`
    : ev.allDay
      ? 'Hele dag'
      : `${formatTime(ev.start)} – ${formatTime(ev.end)} (${formatDuration(ev.start, ev.end)})`;

  // In ingesloten modus op Ufora: open de popup over de VOLLEDIGE Ufora-pagina
  if (IS_EMBEDDED) {
    const activeTheme = document.documentElement.getAttribute('data-theme') || 'light';
    const palette = activeTheme === 'dark' ? COURSE_ACCENT_COLORS_DARK : COURSE_ACCENT_COLORS_LIGHT;
    const accentColor = ev.isDeadline
      ? activeTheme === 'dark' ? '#fb7185' : '#e11d48'
      : isUfora
        ? activeTheme === 'dark' ? '#60a5fa' : '#1e64c8'
        : palette[getCourseColorIndex(ev.courseKey)];

    window.parent.postMessage(
      {
        type: 'UFORA_PLUS_OPEN_EVENT_MODAL',
        payload: {
          title: ev.title,
          courseCode: ev.courseCode || '',
          activityType: ev.activityType || '',
          extraTags: ev.extraTags || [],
          isUfora,
          isDeadline: Boolean(ev.isDeadline),
          accentColor,
          theme: activeTheme,
          dateText,
          timeText,
          location: ev.location || '',
          description: ev.description || '',
          uforaLink: ev.uforaLink || '',
        },
      },
      '*'
    );
    return;
  }

  if (ev.isDeadline) {
    els.eventModalAccent.className = 'modal-accent';
    els.eventModalAccent.style.background = 'var(--ufora-border)';
  } else if (isUfora) {
    els.eventModalAccent.className = 'modal-accent';
    els.eventModalAccent.style.background = 'var(--ufora-timed-border)';
  } else {
    els.eventModalAccent.style.background = '';
    els.eventModalAccent.className = `modal-accent color-${getCourseColorIndex(ev.courseKey)}`;
  }

  els.eventModalMeta.textContent = '';
  if (isUfora) {
    const srcPill = document.createElement('span');
    srcPill.className = 'meta-pill ufora-source';
    srcPill.textContent = 'Ufora';
    els.eventModalMeta.appendChild(srcPill);
  }
  if (ev.courseCode) {
    const pill = document.createElement('span');
    pill.className = 'meta-pill';
    pill.textContent = ev.courseCode;
    els.eventModalMeta.appendChild(pill);
  }
  if (ev.activityType) {
    const pill = document.createElement('span');
    pill.className = ev.isDeadline ? 'meta-pill ufora-deadline-pill' : 'meta-pill';
    pill.textContent = ev.activityType;
    els.eventModalMeta.appendChild(pill);
  }
  for (const tag of ev.extraTags || []) {
    const pill = document.createElement('span');
    pill.className = 'meta-pill';
    pill.textContent = tag;
    els.eventModalMeta.appendChild(pill);
  }

  els.eventModalTitle.textContent = ev.title;
  els.eventModalDate.textContent = dateText;
  els.eventModalTime.textContent = timeText;

  if (ev.location) {
    els.eventModalLocationRow.classList.remove('hidden');
    els.eventModalLocation.textContent = ev.location;
  } else {
    els.eventModalLocationRow.classList.add('hidden');
  }

  if (ev.description) {
    els.eventModalDescRow.classList.remove('hidden');
    els.eventModalDescription.textContent = ev.description;
  } else {
    els.eventModalDescRow.classList.add('hidden');
  }

  if (ev.uforaLink) {
    els.eventModalUforaLink.href = ev.uforaLink;
    els.eventModalActions.classList.remove('hidden');
  } else {
    els.eventModalActions.classList.add('hidden');
  }

  els.eventModal.classList.remove('hidden');
  reportEmbeddedHeight();
}

function closeEventModal() {
  if (IS_EMBEDDED) {
    window.parent.postMessage({ type: 'UFORA_PLUS_CLOSE_EVENT_MODAL' }, '*');
  }
  els.eventModal.classList.add('hidden');
  reportEmbeddedHeight();
}

function getTimeEditCoverageText() {
  const list = appState.timeeditEvents;
  if (!list || list.length === 0) return '';
  const first = list[0].start;
  const last = list[list.length - 1].start;
  const fmt = (d) => `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  return `${list.length} lessen geladen (${fmt(first)} t.e.m. ${fmt(last)})`;
}

function renderToolCheckboxes(container, toolNames, emptyText = '', isHome = false) {
  if (!container) return;
  container.textContent = '';

  if (toolNames.length === 0) {
    if (emptyText) {
      const p = document.createElement('p');
      p.className = 'tools-empty-hint';
      p.textContent = emptyText;
      container.appendChild(p);
    }
    return;
  }

  const getList = () => (isHome ? appState.pinnedHomeTools : appState.pinnedNavbarTools);
  const setList = (next) => {
    if (isHome) appState.pinnedHomeTools = next;
    else appState.pinnedNavbarTools = next;
  };
  const pinnedSet = new Set(getList().map((t) => t.toLowerCase()));

  for (const name of toolNames) {
    const label = document.createElement('label');
    label.className = 'tool-check';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = pinnedSet.has(name.toLowerCase());
    cb.addEventListener('change', async () => {
      const key = name.toLowerCase();
      let list = getList();
      if (cb.checked) {
        if (!list.some((t) => t.toLowerCase() === key)) {
          list = [...list, name];
        }
      } else {
        list = list.filter((t) => t.toLowerCase() !== key);
      }
      setList(list);
      if (isHome) {
        await sendMessage({
          type: 'UPDATE_PINNED_HOME_TOOLS',
          pinnedHomeTools: appState.pinnedHomeTools,
        });
      } else {
        await sendMessage({
          type: 'UPDATE_PINNED_TOOLS',
          pinnedNavbarTools: appState.pinnedNavbarTools,
        });
      }
    });

    const span = document.createElement('span');
    span.textContent = name;
    span.title = name;

    label.append(cb, span);
    container.appendChild(label);
  }
}

function renderHeaderVisibilityCheckboxes(container, names, isHome) {
  if (!container) return;
  container.textContent = '';
  const getHidden = () => (isHome ? appState.hiddenHomeHeaderItems : appState.hiddenCourseHeaderItems);
  const setHidden = (next) => {
    if (isHome) appState.hiddenHomeHeaderItems = next;
    else appState.hiddenCourseHeaderItems = next;
  };
  const hiddenSet = new Set(getHidden().map((x) => x.toLowerCase()));

  for (const name of names) {
    const label = document.createElement('label');
    label.className = 'tool-check';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !hiddenSet.has(name.toLowerCase());
    cb.addEventListener('change', async () => {
      const key = name.toLowerCase();
      let list = getHidden();
      if (cb.checked) {
        list = list.filter((x) => x.toLowerCase() !== key);
      } else if (!list.some((x) => x.toLowerCase() === key)) {
        list = [...list, name];
      }
      setHidden(list);
      await sendMessage({
        type: 'UPDATE_HIDDEN_HEADER_ITEMS',
        ...(isHome
          ? { hiddenHomeHeaderItems: appState.hiddenHomeHeaderItems }
          : { hiddenCourseHeaderItems: appState.hiddenCourseHeaderItems }),
      });
    });

    const span = document.createElement('span');
    span.textContent = name;
    span.title = name;

    label.append(cb, span);
    container.appendChild(label);
  }
}

function renderSettingsToolsSection() {
  const uforaTools = mergeToolLists(
    DEFAULT_UFORA_TOOLS,
    appState.discoveredTools?.uforaTools || []
  );
  const otherTools = mergeToolLists([], appState.discoveredTools?.otherTools || []);
  const homeTools = mergeToolLists([], appState.discoveredTools?.homeTools || []);
  const homeHeaderItems = mergeToolLists(
    DEFAULT_HOME_HEADER_ITEMS,
    appState.discoveredHeaderItems?.home || []
  );
  const courseHeaderItems = mergeToolLists(
    DEFAULT_COURSE_HEADER_ITEMS,
    appState.discoveredHeaderItems?.course || []
  );

  renderToolCheckboxes(els.settingsUforaToolsList, uforaTools);
  renderToolCheckboxes(
    els.settingsOtherToolsList,
    otherTools,
    'Open een vak op Ufora om Overige tools automatisch te laden.'
  );
  renderToolCheckboxes(
    els.settingsHomeToolsList,
    homeTools,
    'Open de Ufora-homepagina om items uit Andere automatisch te laden.',
    true
  );
  renderHeaderVisibilityCheckboxes(els.settingsHomeHeaderItems, homeHeaderItems, true);
  renderHeaderVisibilityCheckboxes(els.settingsCourseHeaderItems, courseHeaderItems, false);
}

function openSettingsModal() {
  els.settingsUrlInput.value = appState.icalUrl || '';
  if (appState.icalUrl && appState.timeeditEvents.length > 0) {
    els.settingsUrlStatus.textContent = getTimeEditCoverageText();
    els.settingsUrlStatus.className = 'form-status success';
  } else {
    els.settingsUrlStatus.classList.add('hidden');
  }
  els.settingsDisconnectBtn.classList.toggle('hidden', !appState.icalUrl && !appState.demoMode);
  els.settingEnabled.checked = appState.enabled;
  els.settingIncludeUfora.checked = appState.settings.includeUfora !== false;
  els.settingShowCode.checked = Boolean(appState.settings.showCourseCode);
  els.settingWeekend.value = appState.settings.showWeekend || 'auto';
  els.settingTheme.value =
    appState.settings.theme === 'dark' || appState.settings.theme === 'system'
      ? appState.settings.theme
      : 'light';
  els.settingHighlightActiveNav.checked = appState.settings.highlightActiveNav !== false;
  els.settingCourseSwitcher.checked = appState.settings.courseSwitcherEnabled !== false;
  els.settingCourseHomeLink.checked = appState.settings.courseHomeLinkEnabled !== false;
  els.settingHomeSplitTabs.checked = appState.settings.homeSplitTabs !== false;
  els.settingHomeDefaultTab.value = appState.settings.homeDefaultTab === 'announcements' ? 'announcements' : 'courses';
  els.settingHomeMergeDropdowns.checked = appState.settings.homeMergeDropdowns !== false;
  els.settingHomeHideDropdowns.checked = appState.settings.homeHideDropdowns !== false;
  els.settingHomeFixFooter.checked = appState.settings.homeFixFooter !== false;
  els.settingRenameDownloads.checked = appState.settings.renameDownloads !== false;
  els.settingContentViewMode.value = appState.settings.contentViewMode || 'ufora';
  els.settingPinNavbarEnabled.checked = appState.settings.pinNavbarEnabled !== false;
  els.settingsToolsContainer.classList.toggle('is-disabled', !els.settingPinNavbarEnabled.checked);
  renderSettingsToolsSection();
  els.settingsModal.classList.remove('hidden');
  reportEmbeddedHeight();
}

function closeSettingsModal() {
  els.settingsModal.classList.add('hidden');
  reportEmbeddedHeight();
}

/* ==========================================================================
   Data laden, koppelen & verversen
   ========================================================================== */

function showErrorBanner(text) {
  els.errorBannerText.textContent = text;
  els.errorBanner.classList.remove('hidden');
}

function hideErrorBanner() {
  els.errorBanner.classList.add('hidden');
}

async function ensureHostPermission(rawUrl) {
  const normalized = normalizeIcalUrl(rawUrl);
  if (!normalized || isKnownHost(normalized)) return true;

  const origin = getOriginPattern(normalized);
  if (!origin) return true;

  try {
    const already = await chrome.permissions.contains({ origins: [origin] });
    if (already) return true;
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return true;
  }
}

async function connectIcalUrl(rawUrl, statusEl, submitBtn, closeModalOnSuccess = false) {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    statusEl.textContent = 'Plak eerst je TimeEdit- of iCal-link.';
    statusEl.className = statusEl.id === 'onboardingError' ? 'form-error' : 'form-status error';
    return;
  }

  // Vraag optionele toestemming enkel als de link op een ander domein dan UGent/TimeEdit staat
  const granted = await ensureHostPermission(trimmed);
  if (!granted) {
    statusEl.textContent = 'Toestemming geweigerd om dit domein op te halen.';
    statusEl.className = statusEl.id === 'onboardingError' ? 'form-error' : 'form-status error';
    return;
  }

  const originalBtnText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Ophalen...';
  statusEl.classList.add('hidden');

  const res = await sendMessage({ type: 'SAVE_ICAL_URL', url: trimmed });
  submitBtn.disabled = false;
  submitBtn.textContent = originalBtnText;

  if (!res.ok) {
    statusEl.textContent = res.error || 'Kon het rooster niet laden.';
    statusEl.className = statusEl.id === 'onboardingError' ? 'form-error' : 'form-status error';
    return;
  }

  appState.icalUrl = res.finalUrl;
  appState.demoMode = false;
  appState.cachedAt = res.cachedAt;
  appState.timeeditEvents = parseIcs(res.icsText);
  hideErrorBanner();

  // Spring naar huidige week (of eerste week met lessen als deze week leeg is)
  appState.weekStart = getMonday(new Date());
  renderAll();
  refreshUforaEvents();

  if (closeModalOnSuccess) {
    statusEl.textContent = `Opgeslagen! ${res.eventCount} lessen geladen.`;
    statusEl.className = 'form-status success';
    setTimeout(() => closeSettingsModal(), 700);
  }
}

async function refreshUforaEvents() {
  if (appState.demoMode || appState.settings.includeUfora === false) return;

  if (IS_EMBEDDED) {
    // Vraag het Ufora-oudervenster om same-origin te synchroniseren
    window.parent.postMessage({ type: 'UFORA_PLUS_SYNC_UFORA' }, 'https://ufora.ugent.be');
    return;
  }

  const res = await sendMessage({ type: 'REFRESH_UFORA' });
  if (res.ok && Array.isArray(res.events)) {
    appState.uforaEvents = hydrateUforaEvents(res.events);
    appState.uforaCachedAt = res.fetchedAt || Date.now();
    renderAll();
  }
}

async function refreshSchedule(silent = false) {
  if (!appState.icalUrl || appState.isRefreshing) return;
  appState.isRefreshing = true;
  els.refreshBtn.classList.add('spinning');

  const [teRes] = await Promise.all([
    sendMessage({ type: 'REFRESH_ICS' }),
    refreshUforaEvents(),
  ]);

  appState.isRefreshing = false;
  els.refreshBtn.classList.remove('spinning');

  if (teRes.ok && teRes.icsText) {
    appState.cachedAt = teRes.cachedAt;
    appState.timeeditEvents = parseIcs(teRes.icsText);
    hideErrorBanner();
    renderAll();
  } else if (!silent) {
    showErrorBanner(
      teRes.error || 'Vernieuwen mislukt. Je ziet momenteel de laatst opgeslagen versie.'
    );
  }
}

async function loadInitialState() {
  const res = await sendMessage({ type: 'GET_STATE' });
  if (!res.ok || !res.state) {
    renderAll();
    return;
  }

  const st = res.state;
  appState.icalUrl = st.icalUrl;
  appState.enabled = st.enabled;
  appState.demoMode = st.demoMode;
  appState.cachedAt = st.cachedAt;
  appState.uforaCachedAt = st.uforaCachedAt || null;
  appState.settings = st.settings;
  appState.pinnedNavbarTools = Array.isArray(st.pinnedNavbarTools) ? st.pinnedNavbarTools : [];
  appState.pinnedHomeTools = Array.isArray(st.pinnedHomeTools) ? st.pinnedHomeTools : [];
  appState.hiddenHomeHeaderItems = Array.isArray(st.hiddenHomeHeaderItems)
    ? st.hiddenHomeHeaderItems
    : [];
  appState.hiddenCourseHeaderItems = Array.isArray(st.hiddenCourseHeaderItems)
    ? st.hiddenCourseHeaderItems
    : [];
  appState.discoveredTools = st.discoveredTools || { uforaTools: [], otherTools: [], homeTools: [] };
  appState.discoveredHeaderItems = st.discoveredHeaderItems || { home: [], course: [] };

  applyTheme(appState.settings.theme);

  if (appState.demoMode) {
    appState.timeeditEvents = generateDemoEvents();
    appState.uforaEvents = generateDemoUforaEvents();
    renderAll();
    return;
  }

  appState.uforaEvents = hydrateUforaEvents(st.cachedUforaEvents || []);

  if (appState.icalUrl && st.cachedIcs) {
    try {
      appState.timeeditEvents = parseIcs(st.cachedIcs);
    } catch {
      appState.timeeditEvents = [];
    }
    renderAll();

    // Ververs stil op de achtergrond als de cache ouder is dan 15 min
    const isStale = !st.cachedAt || Date.now() - st.cachedAt > CACHE_TTL_MS;
    if (isStale) {
      refreshSchedule(true);
    } else if (!IS_EMBEDDED) {
      const uforaStale = !st.uforaCachedAt || Date.now() - st.uforaCachedAt > CACHE_TTL_MS;
      if (uforaStale) refreshUforaEvents();
    }
  } else if (appState.icalUrl) {
    renderAll();
    refreshSchedule(false);
  } else {
    renderAll();
  }
}

/* ==========================================================================
   Event Listeners & Sneltoetsen
   ========================================================================== */

function bindEvents() {
  els.prevWeekBtn.addEventListener('click', () => {
    appState.weekStart = addDays(appState.weekStart, -7);
    renderAll();
  });

  els.nextWeekBtn.addEventListener('click', () => {
    appState.weekStart = addDays(appState.weekStart, 7);
    renderAll();
  });

  els.todayBtn.addEventListener('click', () => {
    appState.weekStart = getMonday(new Date());
    renderAll();
  });

  els.viewWeekBtn.addEventListener('click', () => {
    appState.viewMode = 'week';
    renderAll();
  });

  els.viewListBtn.addEventListener('click', () => {
    appState.viewMode = 'list';
    renderAll();
  });

  els.refreshBtn.addEventListener('click', () => refreshSchedule(false));
  els.retryFetchBtn.addEventListener('click', () => refreshSchedule(false));
  els.dismissErrorBtn.addEventListener('click', hideErrorBanner);

  // Onboarding: 1-klik automatisch koppelen op de achtergrond
  const DEFAULT_HINT = 'Het zou kunnen dat er een nieuw tabblad opent waarop je moet inloggen.';

  const resetConnectButton = () => {
    if (els.autoConnectTimeEditBtn) {
      els.autoConnectTimeEditBtn.disabled = false;
      els.autoConnectTimeEditBtn.textContent = 'Koppel via TimeEdit';
    }
    if (els.autoConnectHint) {
      els.autoConnectHint.textContent = DEFAULT_HINT;
    }
  };

  const startAutoConnect = async () => {
    if (els.autoConnectHint) {
      els.autoConnectHint.textContent = 'Bezig met koppelen...';
    }
    if (els.autoConnectTimeEditBtn) {
      els.autoConnectTimeEditBtn.disabled = true;
      els.autoConnectTimeEditBtn.textContent = 'Bezig met koppelen...';
    }
    await sendMessage({ type: 'START_AUTO_CONNECT', source: 'timeedit' });
  };

  els.autoConnectTimeEditBtn.addEventListener('click', startAutoConnect);
  els.settingsAutoTimeEditBtn.addEventListener('click', () => {
    closeSettingsModal();
    startAutoConnect();
  });

  const manualDetails = document.querySelector('.manual-details');
  if (manualDetails) {
    manualDetails.addEventListener('toggle', reportEmbeddedHeight);
  }
  window.addEventListener('resize', reportEmbeddedHeight);

  els.onboardingForm.addEventListener('submit', (e) => {
    e.preventDefault();
    connectIcalUrl(
      els.onboardingUrlInput.value,
      els.onboardingError,
      els.onboardingSubmitBtn,
      false
    );
  });

  if (els.tryDemoBtn) {
    els.tryDemoBtn.addEventListener('click', async () => {
      await sendMessage({ type: 'SET_DEMO_MODE', demoMode: true });
      appState.demoMode = true;
      appState.timeeditEvents = generateDemoEvents();
      appState.uforaEvents = generateDemoUforaEvents();
      appState.weekStart = getMonday(new Date());
      renderAll();
    });
  }

  els.demoConnectBtn.addEventListener('click', openSettingsModal);

  // Modals
  els.closeEventModalBtn.addEventListener('click', closeEventModal);
  els.eventModal.addEventListener('click', (e) => {
    if (e.target === els.eventModal) closeEventModal();
  });

  els.settingsBtn.addEventListener('click', openSettingsModal);
  els.closeSettingsModalBtn.addEventListener('click', closeSettingsModal);
  els.settingsModal.addEventListener('click', (e) => {
    if (e.target === els.settingsModal) closeSettingsModal();
  });

  // Settings form
  els.settingsUrlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    connectIcalUrl(
      els.settingsUrlInput.value,
      els.settingsUrlStatus,
      els.settingsSaveUrlBtn,
      true
    );
  });

  els.settingsDemoBtn.addEventListener('click', async () => {
    await sendMessage({ type: 'SET_DEMO_MODE', demoMode: true });
    appState.demoMode = true;
    appState.timeeditEvents = generateDemoEvents();
    appState.uforaEvents = generateDemoUforaEvents();
    appState.weekStart = getMonday(new Date());
    closeSettingsModal();
    renderAll();
  });

  els.settingsDisconnectBtn.addEventListener('click', async () => {
    await sendMessage({ type: 'DISCONNECT_ICAL' });
    appState.icalUrl = null;
    appState.demoMode = false;
    appState.cachedAt = null;
    appState.timeeditEvents = [];
    appState.events = [];
    hideErrorBanner();
    closeSettingsModal();
    renderAll();
  });

  els.settingEnabled.addEventListener('change', async () => {
    appState.enabled = els.settingEnabled.checked;
    await sendMessage({ type: 'UPDATE_SETTINGS', enabled: appState.enabled });
  });

  els.settingIncludeUfora.addEventListener('change', async () => {
    appState.settings.includeUfora = els.settingIncludeUfora.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { includeUfora: appState.settings.includeUfora },
    });
    renderAll();
    if (appState.settings.includeUfora && !appState.demoMode && appState.uforaEvents.length === 0) {
      refreshUforaEvents();
    }
  });

  els.settingShowCode.addEventListener('change', async () => {
    appState.settings.showCourseCode = els.settingShowCode.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { showCourseCode: appState.settings.showCourseCode },
    });
    renderAll();
  });

  els.settingWeekend.addEventListener('change', async () => {
    appState.settings.showWeekend = els.settingWeekend.value;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { showWeekend: appState.settings.showWeekend },
    });
    renderAll();
  });

  els.settingTheme.addEventListener('change', async () => {
    appState.settings.theme = els.settingTheme.value;
    applyTheme(appState.settings.theme);
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { theme: appState.settings.theme },
    });
  });

  els.settingHighlightActiveNav.addEventListener('change', async () => {
    appState.settings.highlightActiveNav = els.settingHighlightActiveNav.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { highlightActiveNav: appState.settings.highlightActiveNav },
    });
  });

  els.settingCourseSwitcher.addEventListener('change', async () => {
    appState.settings.courseSwitcherEnabled = els.settingCourseSwitcher.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { courseSwitcherEnabled: appState.settings.courseSwitcherEnabled },
    });
  });

  els.settingCourseHomeLink.addEventListener('change', async () => {
    appState.settings.courseHomeLinkEnabled = els.settingCourseHomeLink.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { courseHomeLinkEnabled: appState.settings.courseHomeLinkEnabled },
    });
  });

  els.settingHomeSplitTabs.addEventListener('change', async () => {
    appState.settings.homeSplitTabs = els.settingHomeSplitTabs.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { homeSplitTabs: appState.settings.homeSplitTabs },
    });
  });

  els.settingHomeDefaultTab.addEventListener('change', async () => {
    appState.settings.homeDefaultTab = els.settingHomeDefaultTab.value;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { homeDefaultTab: appState.settings.homeDefaultTab },
    });
  });

  els.settingHomeMergeDropdowns.addEventListener('change', async () => {
    appState.settings.homeMergeDropdowns = els.settingHomeMergeDropdowns.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { homeMergeDropdowns: appState.settings.homeMergeDropdowns },
    });
  });

  els.settingHomeHideDropdowns.addEventListener('change', async () => {
    appState.settings.homeHideDropdowns = els.settingHomeHideDropdowns.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { homeHideDropdowns: appState.settings.homeHideDropdowns },
    });
  });

  els.settingHomeFixFooter.addEventListener('change', async () => {
    appState.settings.homeFixFooter = els.settingHomeFixFooter.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { homeFixFooter: appState.settings.homeFixFooter },
    });
  });

  els.settingRenameDownloads.addEventListener('change', async () => {
    appState.settings.renameDownloads = els.settingRenameDownloads.checked;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { renameDownloads: appState.settings.renameDownloads },
    });
  });

  els.settingContentViewMode.addEventListener('change', async () => {
    appState.settings.contentViewMode = els.settingContentViewMode.value;
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: {
        contentViewMode: appState.settings.contentViewMode,
        contentViewsEnabled: appState.settings.contentViewMode !== 'ufora',
      },
    });
  });

  els.settingPinNavbarEnabled.addEventListener('change', async () => {
    appState.settings.pinNavbarEnabled = els.settingPinNavbarEnabled.checked;
    els.settingsToolsContainer.classList.toggle('is-disabled', !appState.settings.pinNavbarEnabled);
    await sendMessage({
      type: 'UPDATE_SETTINGS',
      settings: { pinNavbarEnabled: appState.settings.pinNavbarEnabled },
    });
  });

  // Zwevende (i)-tooltip die nooit wordt afgeknipt door modal-randen
  let activeTipEl = null;
  const hideInfoTooltip = () => {
    if (activeTipEl) {
      activeTipEl.remove();
      activeTipEl = null;
    }
  };
  const showInfoTooltip = (trigger) => {
    hideInfoTooltip();
    const text = trigger.getAttribute('data-tip');
    if (!text) return;
    const tip = document.createElement('div');
    tip.className = 'floating-tooltip';
    tip.textContent = text;
    document.body.appendChild(tip);
    const r = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    let left = r.left + r.width / 2 - tipRect.width / 2;
    left = Math.max(12, Math.min(window.innerWidth - tipRect.width - 12, left));
    let top = r.top - tipRect.height - 8;
    if (top < 12) top = r.bottom + 8;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    activeTipEl = tip;
  };
  document.querySelectorAll('.info-tip').forEach((btn) => {
    btn.addEventListener('mouseenter', () => showInfoTooltip(btn));
    btn.addEventListener('mouseleave', hideInfoTooltip);
    btn.addEventListener('focus', () => showInfoTooltip(btn));
    btn.addEventListener('blur', hideInfoTooltip);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (activeTipEl) hideInfoTooltip();
      else showInfoTooltip(btn);
    });
  });
  document.addEventListener('click', hideInfoTooltip);

  // Sneltoetsen (wanneer niet in een tekstveld)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeEventModal();
      closeSettingsModal();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (!els.eventModal.classList.contains('hidden')) return;
    if (!els.settingsModal.classList.contains('hidden')) return;

    if (e.key === 'ArrowLeft') {
      appState.weekStart = addDays(appState.weekStart, -7);
      renderAll();
    } else if (e.key === 'ArrowRight') {
      appState.weekStart = addDays(appState.weekStart, 7);
      renderAll();
    } else if (e.key.toLowerCase() === 't') {
      appState.weekStart = getMonday(new Date());
      renderAll();
    } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
      refreshSchedule(false);
    }
  });

  // Luister naar directe koppeling vanuit TimeEdit of achtergrond-sync van Ufora!
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.autoConnectStatus && els.autoConnectHint) {
      const msg = changes.autoConnectStatus.newValue;
      if (msg) els.autoConnectHint.textContent = msg;
    }
    if (changes.autoConnectActive && !changes.autoConnectActive.newValue) {
      resetConnectButton();
    }
    if (changes.pinnedNavbarTools) {
      appState.pinnedNavbarTools = Array.isArray(changes.pinnedNavbarTools.newValue)
        ? changes.pinnedNavbarTools.newValue
        : [];
      if (!els.settingsModal.classList.contains('hidden')) {
        renderSettingsToolsSection();
      }
    }
    if (changes.discoveredTools) {
      appState.discoveredTools = changes.discoveredTools.newValue || { uforaTools: [], otherTools: [] };
      if (!els.settingsModal.classList.contains('hidden')) {
        renderSettingsToolsSection();
      }
    }
    if (changes.icalUrl || changes.cachedIcs || changes.demoMode) {
      resetConnectButton();
      loadInitialState();
    } else if (changes.cachedUforaEvents && !appState.demoMode) {
      appState.uforaEvents = hydrateUforaEvents(changes.cachedUforaEvents.newValue || []);
      appState.uforaCachedAt = changes.uforaCachedAt?.newValue || Date.now();
      renderAll();
    }
  });

  // Volg wijziging van systeemthema enkel als gebruiker expliciet 'Volg systeem' koos
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (appState.settings.theme === 'system') {
      applyTheme('system');
    }
  });

  // Werk de huidige-tijdlijn elke minuut bij
  appState.nowTimer = setInterval(() => {
    if ((appState.icalUrl || appState.demoMode) && appState.viewMode === 'week') {
      renderAll();
    }
  }, 60 * 1000);
}

/* ==========================================================================
   Start
   ========================================================================== */
setupNavigationLinks();
bindEvents();
loadInitialState();
