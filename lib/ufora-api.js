/**
 * Haalt agenda-items en deadlines rechtstreeks op uit Ufora (D2L Brightspace)
 * via de ingelogde browsersessie en zet ze om naar hetzelfde formaat als TimeEdit.
 */

const UFORA_ORIGIN = 'https://ufora.ugent.be';
const MAX_PAGES = 15;
const FALLBACK_LE_VERSION = '1.67';
const FALLBACK_LP_VERSION = '1.43';

const ENTITY_TYPE_LABELS = [
  { match: /dropbox/i, label: 'Opdracht' },
  { match: /quiz/i, label: 'Quiz' },
  { match: /discussion/i, label: 'Discussie' },
  { match: /content/i, label: 'Lesmateriaal' },
  { match: /checklist/i, label: 'Checklist' },
  { match: /survey/i, label: 'Enquête' },
  { match: /grade/i, label: 'Evaluatie' },
];

/**
 * Zet HTML uit Brightspace-beschrijvingen om naar propere platte tekst.
 */
export function stripHtmlToText(input) {
  if (!input || typeof input !== 'string') return '';
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getEntityTypeLabel(entity) {
  const rawType = entity?.AssociatedEntityType || '';
  for (const entry of ENTITY_TYPE_LABELS) {
    if (entry.match.test(rawType)) return entry.label;
  }
  return '';
}

function resolveUforaLink(rawEvent) {
  const rawLink = rawEvent?.AssociatedEntity?.Link;
  if (rawLink && typeof rawLink === 'string') {
    try {
      const resolved = new URL(rawLink, UFORA_ORIGIN);
      if (resolved.hostname === 'ufora.ugent.be') {
        return resolved.toString();
      }
    } catch {
      // Fallback hieronder
    }
  }
  if (rawEvent?.OrgUnitId) {
    return `${UFORA_ORIGIN}/d2l/home/${rawEvent.OrgUnitId}`;
  }
  return `${UFORA_ORIGIN}/d2l/le/calendar/6606?ufora_native=1`;
}

/**
 * Parset een lokale Brightspace StartDay/EndDay string (bv. "2026-12-04T00:00:00.000")
 * naar een lokaal Date-object op middernacht.
 */
function parseLocalDay(str) {
  if (!str || typeof str !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

/**
 * Zet een lijst ruwe Brightspace EventDataInfo-objecten om naar serialiseerbare
 * event-objecten (startIso/endIso) die naadloos naast TimeEdit-lessen passen.
 */
export function normalizeUforaRawEvents(rawObjects, orgUnitNameMap = {}) {
  if (!Array.isArray(rawObjects)) return [];

  const seenIds = new Set();
  const normalized = [];

  for (let i = 0; i < rawObjects.length; i++) {
    const raw = rawObjects[i];
    if (!raw || typeof raw !== 'object') continue;

    const uid = raw.CalendarEventId ? `ufora_${raw.CalendarEventId}` : `ufora_idx_${i}`;
    if (seenIds.has(uid)) continue;
    seenIds.add(uid);

    const isAllDay = Boolean(raw.IsAllDayEvent);
    let start = null;
    let end = null;
    let isDeadline = false;
    let deadlineLabel = '';

    if (isAllDay) {
      start = parseLocalDay(raw.StartDay || raw.StartDateTime);
      end = parseLocalDay(raw.EndDay || raw.EndDateTime);
      if (!start && end) {
        start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1, 0, 0, 0, 0);
      }
      if (start && (!end || end <= start)) {
        end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, 0, 0, 0, 0);
      }
    } else {
      const parsedStart = raw.StartDateTime ? new Date(raw.StartDateTime) : null;
      const parsedEnd = raw.EndDateTime ? new Date(raw.EndDateTime) : null;
      const validStart = parsedStart && !Number.isNaN(parsedStart.getTime()) ? parsedStart : null;
      const validEnd = parsedEnd && !Number.isNaN(parsedEnd.getTime()) ? parsedEnd : null;

      if (!validStart && validEnd) {
        // Typische Ufora-deadline (enkel eindtijdstip, bv. 23:59)
        start = validEnd;
        end = validEnd;
        isDeadline = true;
      } else if (validStart && !validEnd) {
        start = validStart;
        end = validStart;
        isDeadline = true;
      } else if (validStart && validEnd) {
        const diffMs = validEnd.getTime() - validStart.getTime();
        if (diffMs <= 5 * 60 * 1000) {
          // Punt-in-de-tijd event (bv. Brightspace inleverdeadline met gelijke start/eindtijd)
          start = validEnd >= validStart ? validEnd : validStart;
          end = start;
          isDeadline = true;
        } else {
          start = validStart;
          end = validEnd;
        }
      } else if (raw.StartDay) {
        start = parseLocalDay(raw.StartDay);
        end = start
          ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, 0, 0, 0, 0)
          : null;
      }
    }

    if (!start || Number.isNaN(start.getTime())) continue;
    if (!end || Number.isNaN(end.getTime())) end = start;

    const entityLabel = getEntityTypeLabel(raw.AssociatedEntity);
    const title = (raw.Title || '').trim() || 'Ufora-item';
    const courseName =
      (raw.OrgUnitName || '').trim() ||
      (raw.OrgUnitId && orgUnitNameMap[raw.OrgUnitId]) ||
      '';

    // Herken deadlines ook aan Brightspace-titelpatroon ("... - Inleverdatum" / "Due")
    if (!isAllDay && !isDeadline && entityLabel && /(due|inlever|deadline|einddatum)/i.test(title)) {
      if (end.getTime() - start.getTime() <= 15 * 60 * 1000) {
        isDeadline = true;
      }
    }

    if (isDeadline) {
      const hh = String(start.getHours()).padStart(2, '0');
      const mm = String(start.getMinutes()).padStart(2, '0');
      deadlineLabel = `${hh}:${mm}`;
    }

    const descriptionParts = [];
    if (courseName) {
      descriptionParts.push(`Vak op Ufora: ${courseName}`);
    }
    const cleanDesc = stripHtmlToText(raw.Description || '');
    if (cleanDesc) {
      descriptionParts.push(cleanDesc);
    }

    const location = (raw.Location || '').trim() || courseName;
    const activityType = isDeadline
      ? entityLabel
        ? `Deadline · ${entityLabel}`
        : 'Deadline'
      : entityLabel || 'Ufora';

    normalized.push({
      id: uid,
      source: 'ufora',
      isDeadline,
      deadlineLabel,
      allDay: isAllDay || !raw.StartDateTime && !raw.EndDateTime,
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      title,
      courseCode: '',
      courseName,
      activityType,
      extraTags: courseName ? [courseName] : [],
      location,
      description: descriptionParts.join('\n\n'),
      uforaLink: resolveUforaLink(raw),
      courseKey: `ufora:${(courseName || title).toLowerCase()}`,
    });
  }

  normalized.sort((a, b) => new Date(a.startIso) - new Date(b.startIso));
  return normalized;
}

/**
 * Zet gecachete Ufora-events (met ISO strings) terug om naar runtime event-objecten met Date-instanties.
 */
export function hydrateUforaEvents(serializedEvents) {
  if (!Array.isArray(serializedEvents)) return [];
  return serializedEvents
    .map((ev) => ({
      ...ev,
      start: new Date(ev.startIso),
      end: new Date(ev.endIso),
    }))
    .filter((ev) => !Number.isNaN(ev.start.getTime()) && !Number.isNaN(ev.end.getTime()));
}

async function fetchJson(url) {
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
    },
  });

  // Als Ufora doorstuurt naar de Microsoft-loginpagina, is de gebruiker niet ingelogd
  if (res.redirected) {
    try {
      const finalHost = new URL(res.url).hostname;
      if (finalHost !== 'ufora.ugent.be') {
        return { ok: false, status: 401, authRequired: true };
      }
    } catch {
      return { ok: false, status: 401, authRequired: true };
    }
  }

  if (res.status === 401 || res.status === 403) {
    return { ok: false, status: res.status, authRequired: true };
  }

  if (!res.ok) {
    return { ok: false, status: res.status };
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('json')) {
    return { ok: false, status: 401, authRequired: true };
  }

  const data = await res.json();
  return { ok: true, status: res.status, data };
}

async function discoverApiVersions(origin) {
  const res = await fetchJson(`${origin}/d2l/api/versions/`);
  if (!res.ok || !Array.isArray(res.data)) {
    return {
      le: FALLBACK_LE_VERSION,
      lp: FALLBACK_LP_VERSION,
      authRequired: Boolean(res.authRequired),
    };
  }
  const le = res.data.find((v) => v.ProductCode === 'le')?.LatestVersion || FALLBACK_LE_VERSION;
  const lp = res.data.find((v) => v.ProductCode === 'lp')?.LatestVersion || FALLBACK_LP_VERSION;
  return { le, lp, authRequired: false };
}

async function fetchPagedObjects(initialUrl, origin) {
  const items = [];
  let nextUrl = initialUrl;
  let page = 0;

  while (nextUrl && page < MAX_PAGES) {
    page++;
    const resolved = nextUrl.startsWith('http') ? nextUrl : `${origin}${nextUrl}`;
    const res = await fetchJson(resolved);
    if (!res.ok) {
      return { ok: false, status: res.status, authRequired: res.authRequired, items };
    }

    const payload = res.data;
    if (Array.isArray(payload)) {
      items.push(...payload);
      break;
    }

    if (Array.isArray(payload?.Objects)) {
      items.push(...payload.Objects);
      nextUrl = payload.Next || null;
    } else if (Array.isArray(payload?.Items)) {
      items.push(...payload.Items);
      nextUrl = payload.PagingInfo?.HasMoreItems ? payload.PagingInfo?.Bookmark : null;
      if (nextUrl && !nextUrl.startsWith('http') && !nextUrl.startsWith('/')) {
        // Bookmark parameter
        const u = new URL(initialUrl, origin);
        u.searchParams.set('bookmark', nextUrl);
        nextUrl = u.toString();
      }
    } else {
      break;
    }
  }

  return { ok: true, items };
}

async function fetchActiveEnrollments(origin, lpVersion) {
  const url = `${origin}/d2l/api/lp/${lpVersion}/enrollments/myenrollments/?isActive=true`;
  const res = await fetchPagedObjects(url, origin);
  if (!res.ok) return { ids: [], nameMap: {} };

  const ids = [];
  const nameMap = {};
  for (const item of res.items) {
    const ou = item?.OrgUnit;
    if (ou?.Id) {
      ids.push(ou.Id);
      if (ou.Name) nameMap[ou.Id] = ou.Name;
    }
  }
  return { ids, nameMap };
}

/**
 * Haalt alle Ufora-agenda-items en deadlines van de ingelogde student op
 * over een venster van 35 dagen terug tot 180 dagen vooruit.
 */
export async function fetchUforaCalendarEvents(origin = UFORA_ORIGIN) {
  const versions = await discoverApiVersions(origin);
  if (versions.authRequired) {
    return { ok: false, authRequired: true, events: [] };
  }

  const now = new Date();
  const startWindow = new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000);
  const endWindow = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const qs = `startDateTime=${encodeURIComponent(startWindow.toISOString())}&endDateTime=${encodeURIComponent(endWindow.toISOString())}`;

  // 1. Probeer rechtstreeks alle persoonlijke/vak-events op te halen
  let directUrl = `${origin}/d2l/api/le/${versions.le}/calendar/events/myEvents/?${qs}`;
  let result = await fetchPagedObjects(directUrl, origin);

  if (result.authRequired) {
    return { ok: false, authRequired: true, events: [] };
  }

  let rawItems = result.ok ? result.items : [];
  let orgUnitNameMap = {};

  // 2. Als de Brightspace-instantie orgUnitIdsCSV vereist (400) of niets teruggaf,
  // haal dan de actieve vakken op en vraag expliciet per vak-ID op
  if ((!result.ok && result.status === 400) || (result.ok && rawItems.length === 0)) {
    const enrollments = await fetchActiveEnrollments(origin, versions.lp);
    orgUnitNameMap = enrollments.nameMap;

    if (enrollments.ids.length > 0) {
      const mergedRaw = [...rawItems];
      for (let i = 0; i < enrollments.ids.length; i += 50) {
        const chunk = enrollments.ids.slice(i, i + 50).join(',');
        const chunkUrl = `${origin}/d2l/api/le/${versions.le}/calendar/events/myEvents/?orgUnitIdsCSV=${chunk}&${qs}`;
        const chunkRes = await fetchPagedObjects(chunkUrl, origin);
        if (chunkRes.ok) {
          mergedRaw.push(...chunkRes.items);
        }
      }
      rawItems = mergedRaw;
    }
  } else if (rawItems.some((ev) => ev?.OrgUnitId && !ev?.OrgUnitName)) {
    // Vul ontbrekende vaknamen aan als Brightspace alleen OrgUnitId meegaf
    const enrollments = await fetchActiveEnrollments(origin, versions.lp);
    orgUnitNameMap = enrollments.nameMap;
  }

  const events = normalizeUforaRawEvents(rawItems, orgUnitNameMap);
  return {
    ok: true,
    authRequired: false,
    events,
    fetchedAt: Date.now(),
  };
}

/**
 * Genereert twee realistische Ufora-voorbeelddeadlines voor de demoweergave.
 */
export function generateDemoUforaEvents(referenceDate = new Date()) {
  const monday = new Date(referenceDate);
  monday.setHours(0, 0, 0, 0);
  const dayOfWeek = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - dayOfWeek);

  const wed = new Date(monday);
  wed.setDate(monday.getDate() + 2);
  wed.setHours(23, 59, 0, 0);

  const fri = new Date(monday);
  fri.setDate(monday.getDate() + 4);
  fri.setHours(18, 0, 0, 0);

  const rawSamples = [
    {
      CalendarEventId: 990001,
      OrgUnitId: 6606,
      OrgUnitName: 'Programmeren',
      Title: 'Practicum 3 inleveren',
      Description: '<p>Upload je oplossing als <strong>.zip</strong> in de Ufora-opdrachtenmap voor middernacht.</p>',
      StartDateTime: wed.toISOString(),
      EndDateTime: wed.toISOString(),
      IsAllDayEvent: false,
      AssociatedEntity: {
        AssociatedEntityType: 'D2L.LE.Dropbox.Dropbox',
        Link: '/d2l/home',
      },
    },
    {
      CalendarEventId: 990002,
      OrgUnitId: 6606,
      OrgUnitName: 'Inleiding tot Statistiek',
      Title: 'Online zelftest Hoofdstuk 4',
      Description: '<p>Verplichte tussentijdse zelftest op Ufora (15 min).</p>',
      StartDateTime: fri.toISOString(),
      EndDateTime: fri.toISOString(),
      IsAllDayEvent: false,
      AssociatedEntity: {
        AssociatedEntityType: 'D2L.LE.Quizzing.Quiz',
        Link: '/d2l/home',
      },
    },
  ];

  return hydrateUforaEvents(normalizeUforaRawEvents(rawSamples));
}
