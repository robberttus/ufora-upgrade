import { parseIcs, generateDemoEvents } from './lib/ics-parser.js';
import { hydrateUforaEvents, generateDemoUforaEvents } from './lib/ufora-api.js';
import {
  DEFAULT_UFORA_TOOLS,
  DEFAULT_HOME_HEADER_ITEMS,
  DEFAULT_COURSE_HEADER_ITEMS,
  mergeToolLists,
} from './lib/ufora-tools.js';

const DAY_NAMES = ['Zo', 'Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za'];
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

const statusBadge = document.getElementById('statusBadge');
const nextClassCard = document.getElementById('nextClassCard');
const nextClassLabel = document.getElementById('nextClassLabel');
const nextClassTitle = document.getElementById('nextClassTitle');
const nextClassTime = document.getElementById('nextClassTime');
const nextClassLocation = document.getElementById('nextClassLocation');
const nextDeadlineCard = document.getElementById('nextDeadlineCard');
const nextDeadlineTitle = document.getElementById('nextDeadlineTitle');
const nextDeadlineMeta = document.getElementById('nextDeadlineMeta');
const setupCard = document.getElementById('setupCard');
const openScheduleBtn = document.getElementById('openScheduleBtn');
const enabledToggle = document.getElementById('enabledToggle');
const highlightNavToggle = document.getElementById('highlightNavToggle');
const courseSwitcherToggle = document.getElementById('courseSwitcherToggle');
const courseHomeLinkToggle = document.getElementById('courseHomeLinkToggle');
const homeSplitTabsToggle = document.getElementById('homeSplitTabsToggle');
const homeDefaultTabSelect = document.getElementById('homeDefaultTabSelect');
const homeMergeDropdownsToggle = document.getElementById('homeMergeDropdownsToggle');
const homeHideDropdownsToggle = document.getElementById('homeHideDropdownsToggle');
const homeFixFooterToggle = document.getElementById('homeFixFooterToggle');
const renameDownloadsToggle = document.getElementById('renameDownloadsToggle');
const contentViewModeSelect = document.getElementById('contentViewModeSelect');
const pinNavbarToggle = document.getElementById('pinNavbarToggle');
const popupToolsWrap = document.getElementById('popupToolsWrap');
const pinnedCountBadge = document.getElementById('pinnedCountBadge');
const popupUforaTools = document.getElementById('popupUforaTools');
const popupOtherTools = document.getElementById('popupOtherTools');
const popupHomeTools = document.getElementById('popupHomeTools');
const hiddenHeaderCountBadge = document.getElementById('hiddenHeaderCountBadge');
const popupHomeHeaderItems = document.getElementById('popupHomeHeaderItems');
const popupCourseHeaderItems = document.getElementById('popupCourseHeaderItems');

let currentPinnedTools = [];
let currentPinnedHomeTools = [];
let currentHiddenHomeHeader = [];
let currentHiddenCourseHeader = [];

function formatTime(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDayLabel(date, now) {
  if (isSameDay(date, now)) return 'Vandaag';
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (isSameDay(date, tomorrow)) return 'Morgen';
  return `${DAY_NAMES[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

function applyTheme(themePref) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  let resolved = 'light';
  if (themePref === 'dark') {
    resolved = 'dark';
  } else if (themePref === 'system') {
    resolved = prefersDark ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', resolved);
}

function renderNextEvent(timedEvents, uforaEvents) {
  const now = new Date();
  const nonDeadline = timedEvents.filter((ev) => !ev.isDeadline);
  const ongoing = nonDeadline.find((ev) => !ev.allDay && ev.start <= now && ev.end > now);
  const upcoming = nonDeadline.find((ev) => ev.start > now);
  const target = ongoing || upcoming;

  nextClassCard.classList.remove('hidden');

  if (!target) {
    nextClassLabel.className = 'next-label';
    nextClassLabel.textContent = 'Planning';
    nextClassTitle.textContent = 'Geen komende lessen gevonden';
    nextClassTime.textContent = 'Open je rooster om andere weken te bekijken.';
    nextClassLocation.classList.add('hidden');
  } else {
    if (ongoing) {
      nextClassLabel.className = 'next-label is-live';
      nextClassLabel.textContent = '● Nu bezig';
    } else {
      nextClassLabel.className = 'next-label';
      nextClassLabel.textContent = `Volgende les · ${formatDayLabel(target.start, now)}`;
    }

    nextClassTitle.textContent = target.title;
    nextClassTime.textContent = target.allDay
      ? 'Hele dag'
      : `${formatTime(target.start)} – ${formatTime(target.end)}`;

    if (target.location) {
      nextClassLocation.textContent = target.location;
      nextClassLocation.classList.remove('hidden');
    } else {
      nextClassLocation.classList.add('hidden');
    }
  }

  // Toon eerstkomende Ufora-deadline binnen 14 dagen
  const horizon = new Date(now.getTime() + 14 * 86400000);
  const nextDeadline = (uforaEvents || []).find(
    (ev) => ev.isDeadline && ev.start >= now && ev.start <= horizon
  );

  if (nextDeadline) {
    nextDeadlineCard.href = nextDeadline.uforaLink || 'https://ufora.ugent.be/d2l/home';
    nextDeadlineTitle.textContent = nextDeadline.title;
    const coursePart = nextDeadline.courseName ? ` · ${nextDeadline.courseName}` : '';
    nextDeadlineMeta.textContent = `${formatDayLabel(nextDeadline.start, now)} ${nextDeadline.deadlineLabel || formatTime(nextDeadline.start)}${coursePart}`;
    nextDeadlineCard.classList.remove('hidden');
  } else {
    nextDeadlineCard.classList.add('hidden');
  }
}

function updatePinnedCount() {
  if (!pinnedCountBadge) return;
  const n = currentPinnedTools.length + currentPinnedHomeTools.length;
  pinnedCountBadge.textContent = n > 0 ? `${n} vastgemaakt ▾` : 'Kies ▾';
}

function updateHiddenHeaderCount() {
  if (!hiddenHeaderCountBadge) return;
  const n = currentHiddenHomeHeader.length + currentHiddenCourseHeader.length;
  hiddenHeaderCountBadge.textContent = n > 0 ? `${n} verborgen ▾` : 'Alles zichtbaar ▾';
}

function renderPopupHeaderVisibilityList(container, names, isHome) {
  if (!container) return;
  container.textContent = '';
  const getHidden = () => (isHome ? currentHiddenHomeHeader : currentHiddenCourseHeader);
  const setHidden = (next) => {
    if (isHome) currentHiddenHomeHeader = next;
    else currentHiddenCourseHeader = next;
  };
  const hiddenSet = new Set(getHidden().map((x) => x.toLowerCase()));

  for (const name of names) {
    const lbl = document.createElement('label');
    lbl.className = 'popup-tool-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    // Aangevinkt = getoond, uitgevinkt = verborgen
    cb.checked = !hiddenSet.has(name.toLowerCase());
    cb.addEventListener('change', () => {
      const key = name.toLowerCase();
      let list = getHidden();
      if (cb.checked) {
        list = list.filter((x) => x.toLowerCase() !== key);
      } else if (!list.some((x) => x.toLowerCase() === key)) {
        list = [...list, name];
      }
      setHidden(list);
      updateHiddenHeaderCount();
      chrome.runtime.sendMessage({
        type: 'UPDATE_HIDDEN_HEADER_ITEMS',
        ...(isHome
          ? { hiddenHomeHeaderItems: currentHiddenHomeHeader }
          : { hiddenCourseHeaderItems: currentHiddenCourseHeader }),
      });
    });
    const sp = document.createElement('span');
    sp.textContent = name;
    sp.title = name;
    lbl.append(cb, sp);
    container.appendChild(lbl);
  }
}

function renderPopupToolList(container, names, emptyText = '', isHome = false) {
  if (!container) return;
  container.textContent = '';
  if (names.length === 0) {
    if (emptyText) {
      const p = document.createElement('p');
      p.className = 'tools-empty';
      p.textContent = emptyText;
      container.appendChild(p);
    }
    return;
  }

  const getList = () => (isHome ? currentPinnedHomeTools : currentPinnedTools);
  const setList = (next) => {
    if (isHome) currentPinnedHomeTools = next;
    else currentPinnedTools = next;
  };
  const pinnedSet = new Set(getList().map((t) => t.toLowerCase()));
  for (const name of names) {
    const lbl = document.createElement('label');
    lbl.className = 'popup-tool-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = pinnedSet.has(name.toLowerCase());
    cb.addEventListener('change', () => {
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
      updatePinnedCount();
      if (isHome) {
        chrome.runtime.sendMessage({
          type: 'UPDATE_PINNED_HOME_TOOLS',
          pinnedHomeTools: currentPinnedHomeTools,
        });
      } else {
        chrome.runtime.sendMessage({
          type: 'UPDATE_PINNED_TOOLS',
          pinnedNavbarTools: currentPinnedTools,
        });
      }
    });
    const sp = document.createElement('span');
    sp.textContent = name;
    sp.title = name;
    lbl.append(cb, sp);
    container.appendChild(lbl);
  }
}

async function init() {
  chrome.runtime.sendMessage({ type: 'GET_STATE' }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      statusBadge.textContent = 'Fout';
      return;
    }

    const state = res.state;
    applyTheme(state.settings?.theme || 'light');
    enabledToggle.checked = state.enabled !== false;
    highlightNavToggle.checked = state.settings?.highlightActiveNav !== false;
    courseSwitcherToggle.checked = state.settings?.courseSwitcherEnabled !== false;
    courseHomeLinkToggle.checked = state.settings?.courseHomeLinkEnabled !== false;
    homeSplitTabsToggle.checked = state.settings?.homeSplitTabs !== false;
    homeDefaultTabSelect.value = state.settings?.homeDefaultTab === 'announcements' ? 'announcements' : 'courses';
    homeMergeDropdownsToggle.checked = state.settings?.homeMergeDropdowns !== false;
    homeHideDropdownsToggle.checked = state.settings?.homeHideDropdowns !== false;
    homeFixFooterToggle.checked = state.settings?.homeFixFooter !== false;
    renameDownloadsToggle.checked = state.settings?.renameDownloads !== false;
    contentViewModeSelect.value = state.settings?.contentViewMode || 'ufora';
    pinNavbarToggle.checked = state.settings?.pinNavbarEnabled !== false;
    popupToolsWrap.classList.toggle('is-disabled', !pinNavbarToggle.checked);
    const includeUfora = state.settings?.includeUfora !== false;

    currentPinnedTools = Array.isArray(state.pinnedNavbarTools) ? state.pinnedNavbarTools : [];
    currentPinnedHomeTools = Array.isArray(state.pinnedHomeTools) ? state.pinnedHomeTools : [];
    currentHiddenHomeHeader = Array.isArray(state.hiddenHomeHeaderItems)
      ? state.hiddenHomeHeaderItems
      : [];
    currentHiddenCourseHeader = Array.isArray(state.hiddenCourseHeaderItems)
      ? state.hiddenCourseHeaderItems
      : [];
    const disc = state.discoveredTools || { uforaTools: [], otherTools: [], homeTools: [] };
    const discHdr = state.discoveredHeaderItems || { home: [], course: [] };
    updatePinnedCount();
    updateHiddenHeaderCount();
    renderPopupToolList(popupUforaTools, mergeToolLists(DEFAULT_UFORA_TOOLS, disc.uforaTools || []));
    renderPopupToolList(
      popupOtherTools,
      mergeToolLists([], disc.otherTools || []),
      'Open een vak op Ufora om Overige tools te laden.'
    );
    renderPopupToolList(
      popupHomeTools,
      mergeToolLists([], disc.homeTools || []),
      'Open de Ufora-homepagina om items uit Andere te laden.',
      true
    );
    renderPopupHeaderVisibilityList(
      popupHomeHeaderItems,
      mergeToolLists(DEFAULT_HOME_HEADER_ITEMS, discHdr.home || []),
      true
    );
    renderPopupHeaderVisibilityList(
      popupCourseHeaderItems,
      mergeToolLists(DEFAULT_COURSE_HEADER_ITEMS, discHdr.course || []),
      false
    );

    if (state.icalUrl) {
      statusBadge.textContent = 'Gekoppeld';
      statusBadge.className = 'badge connected';
      setupCard.classList.add('hidden');
      openScheduleBtn.textContent = 'Open Lessenrooster';

      let events = [];
      if (state.cachedIcs) {
        try {
          events = parseIcs(state.cachedIcs);
        } catch {
          events = [];
        }
      }
      const uforaEvents = includeUfora
        ? hydrateUforaEvents(state.cachedUforaEvents || [])
        : [];
      const merged = [...events, ...uforaEvents].sort((a, b) => a.start - b.start);
      renderNextEvent(merged, uforaEvents);
    } else if (state.demoMode) {
      statusBadge.textContent = 'Voorbeeld';
      statusBadge.className = 'badge demo';
      setupCard.classList.add('hidden');
      openScheduleBtn.textContent = 'Open Voorbeeldrooster';
      const demoUfora = includeUfora ? generateDemoUforaEvents() : [];
      renderNextEvent(generateDemoEvents(), demoUfora);
    } else {
      statusBadge.textContent = 'Niet gekoppeld';
      statusBadge.className = 'badge';
      nextClassCard.classList.add('hidden');
      nextDeadlineCard.classList.add('hidden');
      setupCard.classList.remove('hidden');
      openScheduleBtn.textContent = 'TimeEdit koppelen';
    }
  });
}

openScheduleBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_SCHEDULE' }, () => {
    window.close();
  });
});

enabledToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    enabled: enabledToggle.checked,
  });
});

highlightNavToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { highlightActiveNav: highlightNavToggle.checked },
  });
});

courseSwitcherToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { courseSwitcherEnabled: courseSwitcherToggle.checked },
  });
});

courseHomeLinkToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { courseHomeLinkEnabled: courseHomeLinkToggle.checked },
  });
});

homeSplitTabsToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { homeSplitTabs: homeSplitTabsToggle.checked },
  });
});

homeDefaultTabSelect.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { homeDefaultTab: homeDefaultTabSelect.value },
  });
});

homeMergeDropdownsToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { homeMergeDropdowns: homeMergeDropdownsToggle.checked },
  });
});

homeHideDropdownsToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { homeHideDropdowns: homeHideDropdownsToggle.checked },
  });
});

homeFixFooterToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { homeFixFooter: homeFixFooterToggle.checked },
  });
});

renameDownloadsToggle.addEventListener('change', () => {
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { renameDownloads: renameDownloadsToggle.checked },
  });
});

contentViewModeSelect.addEventListener('change', () => {
  const mode = contentViewModeSelect.value;
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: {
      contentViewMode: mode,
      contentViewsEnabled: mode !== 'ufora',
    },
  });
});

pinNavbarToggle.addEventListener('change', () => {
  popupToolsWrap.classList.toggle('is-disabled', !pinNavbarToggle.checked);
  chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: { pinNavbarEnabled: pinNavbarToggle.checked },
  });
});

// Zwevende (i)-tooltips in popup
let activeTip = null;
function hideTip() {
  if (activeTip) {
    activeTip.remove();
    activeTip = null;
  }
}
function showTip(trigger) {
  hideTip();
  const text = trigger.getAttribute('data-tip');
  if (!text) return;
  const el = document.createElement('div');
  el.className = 'floating-tooltip';
  el.textContent = text;
  document.body.appendChild(el);
  const r = trigger.getBoundingClientRect();
  const tr = el.getBoundingClientRect();
  let left = r.left + r.width / 2 - tr.width / 2;
  left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, left));
  let top = r.top - tr.height - 6;
  if (top < 8) top = r.bottom + 6;
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
  activeTip = el;
}
document.querySelectorAll('.info-tip').forEach((btn) => {
  btn.addEventListener('mouseenter', () => showTip(btn));
  btn.addEventListener('mouseleave', hideTip);
  btn.addEventListener('focus', () => showTip(btn));
  btn.addEventListener('blur', hideTip);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (activeTip) hideTip();
    else showTip(btn);
  });
});
document.addEventListener('click', hideTip);

init();
