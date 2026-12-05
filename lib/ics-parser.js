/**
 * Robuuste RFC 5545 iCalendar (.ics) parser, geoptimaliseerd voor UGent TimeEdit.
 */

const WINDOWS_TZ_MAP = {
  'Romance Standard Time': 'Europe/Brussels',
  'W. Europe Standard Time': 'Europe/Brussels',
  'Central European Standard Time': 'Europe/Brussels',
  'Central Europe Standard Time': 'Europe/Brussels',
  'GMT Standard Time': 'Europe/London',
  'UTC': 'UTC',
};

const ACTIVITY_TYPES = [
  'hoorcollege',
  'werkcollege',
  'oefening',
  'oefeningen',
  'practicum',
  'practica',
  'seminarie',
  'labo',
  'les',
  'examen',
  'herexamen',
  'evaluatie',
  'feedback',
  'infosessie',
  'groepswerk',
  'project',
  'excursie',
  'stage',
  'lecture',
  'tutorial',
  'seminar',
  'exam',
  'practical',
  'lab',
  'workshop',
];

/**
 * Ontvouwt RFC 5545-vervolgregels (regels die beginnen met spatie of tab).
 */
export function unfoldIcsLines(icsText) {
  if (!icsText || typeof icsText !== 'string') return [];
  const normalized = icsText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const lines = [];

  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      lines.push(line);
    }
  }
  return lines;
}

/**
 * Zet iCalendar escape-sequenties terug naar gewone tekst.
 */
export function unescapeIcsText(text) {
  if (!text) return '';
  return text.replace(/\\([nN,;\\])/g, (_, ch) => {
    if (ch === 'n' || ch === 'N') return '\n';
    return ch;
  });
}

/**
 * Parset een iCal-regel in { name, params, value }.
 */
function parsePropertyLine(line) {
  // Zoek de eerste ':' die niet binnen aanhalingstekens staat
  let inQuotes = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ':' && !inQuotes) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx === -1) return null;

  const header = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);

  // Split header op ';' buiten aanhalingstekens
  const parts = [];
  let current = '';
  inQuotes = false;
  for (let i = 0; i < header.length; i++) {
    const ch = header[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === ';' && !inQuotes) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);

  const name = parts[0].trim().toUpperCase();
  const params = {};
  for (let i = 1; i < parts.length; i++) {
    const eqIdx = parts[i].indexOf('=');
    if (eqIdx !== -1) {
      const pName = parts[i].slice(0, eqIdx).trim().toUpperCase();
      let pVal = parts[i].slice(eqIdx + 1).trim();
      if (pVal.startsWith('"') && pVal.endsWith('"')) {
        pVal = pVal.slice(1, -1);
      }
      params[pName] = pVal;
    }
  }

  return { name, params, value };
}

/**
 * Zet een lokale wandkloktijd in een specifieke IANA-tijdzone om naar een exact Date-object.
 */
function zonedTimeToDate(year, month, day, hour, minute, second, timeZone) {
  const mappedTz = WINDOWS_TZ_MAP[timeZone] || timeZone;
  try {
    // Begin met een UTC-benadering en corrigeer aan de hand van het tijdzoneverschil
    const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: mappedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });

    const getParts = (d) => {
      const obj = {};
      for (const p of fmt.formatToParts(d)) {
        if (p.type !== 'literal') obj[p.type] = Number(p.value);
      }
      return obj;
    };

    const p1 = getParts(utcGuess);
    const asUtc1 = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour === 24 ? 0 : p1.hour, p1.minute, p1.second);
    const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    const offset1 = asUtc1 - utcGuess.getTime();
    const candidate = new Date(desiredUtc - offset1);

    // Tweede pas voor exactheid rond zomer-/wintertijdovergang
    const p2 = getParts(candidate);
    const asUtc2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour === 24 ? 0 : p2.hour, p2.minute, p2.second);
    const offset2 = asUtc2 - candidate.getTime();
    if (offset2 !== offset1) {
      return new Date(desiredUtc - offset2);
    }
    return candidate;
  } catch {
    // Fallback naar lokale browser-tijdzone
    return new Date(year, month - 1, day, hour, minute, second);
  }
}

/**
 * Parset een iCal DTSTART / DTEND waarde.
 */
export function parseIcsDate(rawValue, params = {}) {
  if (!rawValue) return null;
  const val = rawValue.trim();

  // Alleen datum (hele dag): YYYYMMDD
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(val);
  if (dateOnly || params.VALUE === 'DATE') {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(val);
    if (!m) return null;
    const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    return { date, allDay: true };
  }

  // Datum + tijd: YYYYMMDDTHHMMSS(Z?)
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(val);
  if (!dt) return null;

  const year = Number(dt[1]);
  const month = Number(dt[2]);
  const day = Number(dt[3]);
  const hour = Number(dt[4]);
  const minute = Number(dt[5]);
  const second = dt[6] ? Number(dt[6]) : 0;
  const isUtc = Boolean(dt[7]);

  if (isUtc) {
    return {
      date: new Date(Date.UTC(year, month - 1, day, hour, minute, second)),
      allDay: false,
    };
  }

  if (params.TZID) {
    return {
      date: zonedTimeToDate(year, month, day, hour, minute, second, params.TZID),
      allDay: false,
    };
  }

  return {
    date: new Date(year, month - 1, day, hour, minute, second),
    allDay: false,
  };
}

/**
 * Parset RFC 5545 DURATION (bv. PT1H30M, P1D) naar milliseconden.
 */
function parseDurationMs(durStr) {
  if (!durStr) return 0;
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(durStr.trim());
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  const weeks = Number(m[2] || 0);
  const days = Number(m[3] || 0);
  const hours = Number(m[4] || 0);
  const minutes = Number(m[5] || 0);
  const seconds = Number(m[6] || 0);
  return sign * ((((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

/**
 * Slimme opschoning van TimeEdit SUMMARY / LOCATION / DESCRIPTION
 * zodat de kaartjes rustig en direct leesbaar blijven.
 */
export function formatTimeEditFields(rawSummary, rawLocation, rawDescription) {
  const summary = (rawSummary || '').trim();
  const location = (rawLocation || '').trim();
  const description = (rawDescription || '').trim();

  let title = summary || 'Les';
  let courseCode = '';
  let activityType = '';
  let extraTags = [];

  // TimeEdit scheidt velden in SUMMARY soms met komma's: "Vaknaam, Hoorcollege, Groep 1"
  const commaParts = summary
    .split(/\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (commaParts.length > 1) {
    // Verwijder eventueel dubbel herhaalde locatie uit summary
    const locLower = location.toLowerCase();
    const filtered = commaParts.filter((part, idx) => {
      if (idx === 0) return true;
      if (locLower && part.toLowerCase() === locLower) return false;
      return true;
    });

    title = filtered[0] || summary;
    for (let i = 1; i < filtered.length; i++) {
      const part = filtered[i];
      const lower = part.toLowerCase();
      if (!activityType && ACTIVITY_TYPES.some((t) => lower === t || lower.includes(t))) {
        activityType = part;
      } else {
        extraTags.push(part);
      }
    }
  }

  // Herken typische UGent vakcodes vooraan:
  // bv. "E020611A. Fysica", "C004123 - Analyse I", "E012345A: Fysica" of "E044020A Sterkteleer"
  const codeMatch =
    /^([A-Z]\d{5,7}[A-Z]?)\s*[.\-–:]\s*(.+)$/.exec(title) ||
    /^([A-Z]\d{5,7}[A-Z]?)\s+(.+)$/.exec(title);
  if (codeMatch) {
    courseCode = codeMatch[1];
    title = codeMatch[2].replace(/^[.\-–:\s]+/, '').trim();
  }

  // Zoek activiteitstype in beschrijving als nog niet gevonden
  if (!activityType && description) {
    const lines = description.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const typeMatch = /^(?:type|activiteit|lesvorm|activity)\s*:\s*(.+)$/i.exec(line);
      if (typeMatch) {
        activityType = typeMatch[1].trim();
        break;
      }
    }
  }

  // Hoofdletter voor nette weergave van bv. "hoorcollege" -> "Hoorcollege"
  if (activityType) {
    activityType = activityType.charAt(0).toUpperCase() + activityType.slice(1);
  }

  // Schoon locatie op (verwijder dubbele spaties of lege komma's)
  const cleanLocation = location
    .replace(/\s*,\s*,\s*/g, ', ')
    .replace(/^,\s*|,\s*$/g, '')
    .trim();

  // Consistente kleursleutel per vak
  const courseKey = (courseCode || title)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title,
    courseCode,
    activityType,
    extraTags,
    location: cleanLocation,
    description,
    rawSummary: summary,
    courseKey,
  };
}

/**
 * Basis-ondersteuning voor herhalende events (RRULE) mocht een feed die gebruiken.
 */
function expandRecurringEvent(baseEvent, rruleStr, exdates) {
  const parts = {};
  for (const token of rruleStr.split(';')) {
    const [k, v] = token.split('=');
    if (k && v) parts[k.trim().toUpperCase()] = v.trim().toUpperCase();
  }

  const freq = parts.FREQ;
  if (freq !== 'WEEKLY' && freq !== 'DAILY') {
    return [baseEvent];
  }

  const interval = Math.max(1, Number(parts.INTERVAL || 1));
  const maxInstances = Math.min(200, Number(parts.COUNT || 120));
  const durationMs = baseEvent.end.getTime() - baseEvent.start.getTime();

  let untilDate = null;
  if (parts.UNTIL) {
    const parsedUntil = parseIcsDate(parts.UNTIL);
    if (parsedUntil) {
      untilDate = parsedUntil.date;
      if (parsedUntil.allDay) {
        untilDate.setHours(23, 59, 59, 999);
      }
    }
  } else {
    // Veilige bovengrens: 1 jaar na start
    untilDate = new Date(baseEvent.start.getTime() + 370 * 24 * 60 * 60 * 1000);
  }

  const exSet = new Set(exdates.map((d) => d.getTime()));
  const results = [];
  const stepDays = freq === 'WEEKLY' ? 7 * interval : interval;

  for (let i = 0; i < maxInstances; i++) {
    const nextStart = new Date(baseEvent.start.getTime());
    nextStart.setDate(nextStart.getDate() + i * stepDays);
    if (untilDate && nextStart > untilDate) break;
    if (exSet.has(nextStart.getTime())) continue;

    const nextEnd = new Date(nextStart.getTime() + durationMs);
    results.push({
      ...baseEvent,
      id: `${baseEvent.id}_${i}`,
      start: nextStart,
      end: nextEnd,
    });
  }

  return results.length > 0 ? results : [baseEvent];
}

/**
 * Parset een volledige .ics-tekst naar een gesorteerde array van les-objecten.
 */
export function parseIcs(icsText) {
  if (!icsText || !icsText.includes('BEGIN:VCALENDAR')) {
    throw new Error('Geen geldig iCalendar-bestand (BEGIN:VCALENDAR ontbreekt).');
  }

  const lines = unfoldIcsLines(icsText);
  const events = [];
  let inEvent = false;
  let current = null;
  let idx = 0;

  for (const line of lines) {
    const upper = line.trim().toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      current = { exdates: [] };
      continue;
    }

    if (upper === 'END:VEVENT') {
      if (inEvent && current && current.start) {
        let start = current.start.date;
        let allDay = current.start.allDay;
        let end;

        if (current.end) {
          end = current.end.date;
        } else if (current.durationMs) {
          end = new Date(start.getTime() + current.durationMs);
        } else {
          // Default 1 uur voor gewone lessen, 1 dag voor all-day
          end = allDay
            ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)
            : new Date(start.getTime() + 60 * 60 * 1000);
        }

        // Zorg dat eindtijd altijd na starttijd ligt
        if (end <= start) {
          end = new Date(start.getTime() + (allDay ? 86400000 : 3600000));
        }

        const formatted = formatTimeEditFields(
          current.summary,
          current.location,
          current.description
        );

        const baseEvent = {
          id: current.uid || `evt_${idx++}`,
          start,
          end,
          allDay,
          ...formatted,
        };

        if (current.rrule) {
          events.push(...expandRecurringEvent(baseEvent, current.rrule, current.exdates));
        } else {
          events.push(baseEvent);
        }
      }
      inEvent = false;
      current = null;
      continue;
    }

    if (!inEvent || !current) continue;

    const prop = parsePropertyLine(line);
    if (!prop) continue;

    switch (prop.name) {
      case 'UID':
        current.uid = prop.value.trim();
        break;
      case 'SUMMARY':
        current.summary = unescapeIcsText(prop.value);
        break;
      case 'LOCATION':
        current.location = unescapeIcsText(prop.value);
        break;
      case 'DESCRIPTION':
        current.description = unescapeIcsText(prop.value);
        break;
      case 'DTSTART':
        current.start = parseIcsDate(prop.value, prop.params);
        break;
      case 'DTEND':
        current.end = parseIcsDate(prop.value, prop.params);
        break;
      case 'DURATION':
        current.durationMs = parseDurationMs(prop.value);
        break;
      case 'RRULE':
        current.rrule = prop.value.trim();
        break;
      case 'EXDATE': {
        for (const v of prop.value.split(',')) {
          const parsed = parseIcsDate(v, prop.params);
          if (parsed) current.exdates.push(parsed.date);
        }
        break;
      }
      case 'STATUS':
        current.status = prop.value.trim().toUpperCase();
        break;
      default:
        break;
    }
  }

  // Sorteer chronologisch
  events.sort((a, b) => a.start.getTime() - b.start.getTime());
  return events;
}

/**
 * Genereert een realistisch UGent-voorbeeldrooster voor de huidige en volgende week,
 * zodat studenten de weergave meteen kunnen testen voor ze hun link plakken.
 */
export function generateDemoEvents(referenceDate = new Date()) {
  const monday = new Date(referenceDate);
  monday.setHours(0, 0, 0, 0);
  const dayOfWeek = (monday.getDay() + 6) % 7; // Maandag = 0
  monday.setDate(monday.getDate() - dayOfWeek);

  const template = [
    // Maandag
    {
      dayOffset: 0,
      startH: 8, startM: 30, endH: 10, endM: 0,
      summary: 'C003758 - Wiskundige Analyse I, Hoorcollege',
      location: 'Campus Sterre · S9 · Auditorium A2',
      description: 'Lesvorm: Hoorcollege\nDocent: Prof. J. De Vries\nCampus Sterre, Krijgslaan 281',
    },
    {
      dayOffset: 0,
      startH: 10, startM: 15, endH: 12, endM: 0,
      summary: 'C003759 - Algoritmen en Datastructuren, Hoorcollege',
      location: 'Campus Sterre · S9 · Auditorium A1',
      description: 'Lesvorm: Hoorcollege\nDocent: Prof. K. Peeters\nNeem laptop mee voor live voorbeelden.',
    },
    {
      dayOffset: 0,
      startH: 14, startM: 0, endH: 16, endM: 0,
      summary: 'C003760 - Programmeren, Practicum',
      location: 'Campus Sterre · S9 · PC-lokaal 2.1',
      description: 'Lesvorm: Practicum\nGroep: Reeks 2\nBegeleider: M. Vermeulen',
    },
    // Dinsdag
    {
      dayOffset: 1,
      startH: 10, startM: 0, endH: 11, endM: 30,
      summary: 'E012410 - Inleiding tot Statistiek, Hoorcollege',
      location: 'Campus UFO · Auditorium Leon De Meyer',
      description: 'Lesvorm: Hoorcollege\nSint-Pietersnieuwstraat 33',
    },
    {
      dayOffset: 1,
      startH: 13, startM: 30, endH: 15, endM: 30,
      summary: 'C003758 - Wiskundige Analyse I, Oefening',
      location: 'Campus Sterre · S5 · Leslokaal 1.4',
      description: 'Lesvorm: Oefening\nGroep: Reeks 2\nOefeningenreeks 5 voorbereiden.',
    },
    // Woensdag
    {
      dayOffset: 2,
      startH: 8, startM: 30, endH: 10, endM: 0,
      summary: 'C003761 - Computersystemen, Hoorcollege',
      location: 'Campus Plateau · Auditorium A',
      description: 'Lesvorm: Hoorcollege\nJozef Plateaustraat 22',
    },
    {
      dayOffset: 2,
      startH: 10, startM: 30, endH: 12, endM: 30,
      summary: 'C003759 - Algoritmen en Datastructuren, Werkcollege',
      location: 'Campus Sterre · S9 · Leslokaal 3.2',
      description: 'Lesvorm: Werkcollege\nGroep: Reeks 2',
    },
    // Donderdag
    {
      dayOffset: 3,
      startH: 9, startM: 0, endH: 11, endM: 0,
      summary: 'C003760 - Programmeren, Hoorcollege',
      location: 'Campus Boekentoren · Blandijn · Aud. B',
      description: 'Lesvorm: Hoorcollege\nBlandijnberg 2',
    },
    {
      dayOffset: 3,
      startH: 13, startM: 0, endH: 14, endM: 30,
      summary: 'E012410 - Inleiding tot Statistiek, Oefening',
      location: 'Campus UFO · Technicum · Leslokaal 1.2',
      description: 'Lesvorm: Oefening\nRekenmachine meenemen.',
    },
    {
      dayOffset: 3,
      startH: 15, startM: 0, endH: 17, endM: 0,
      summary: 'C003761 - Computersystemen, Labo',
      location: 'Campus Plateau · Labo Elektronica',
      description: 'Lesvorm: Labo\nGroep: Reeks 2',
    },
    // Vrijdag
    {
      dayOffset: 4,
      startH: 10, startM: 0, endH: 12, endM: 0,
      summary: 'C003758 - Wiskundige Analyse I, Hoorcollege',
      location: 'Campus Sterre · S9 · Auditorium A2',
      description: 'Lesvorm: Hoorcollege\nHoofdstuk 6: Integralen',
    },
    {
      dayOffset: 4,
      startH: 13, startM: 30, endH: 15, endM: 0,
      summary: 'C003759 - Algoritmen en Datastructuren, Hoorcollege',
      location: 'Campus Sterre · S9 · Auditorium A1',
      description: 'Lesvorm: Hoorcollege\nGrafen en kortste paden',
    },
  ];

  const events = [];
  // Genereer voor huidige week en volgende week zodat navigatie direct testbaar is
  for (const weekOffset of [0, 1]) {
    template.forEach((item, idx) => {
      const start = new Date(monday);
      start.setDate(monday.getDate() + weekOffset * 7 + item.dayOffset);
      start.setHours(item.startH, item.startM, 0, 0);

      const end = new Date(monday);
      end.setDate(monday.getDate() + weekOffset * 7 + item.dayOffset);
      end.setHours(item.endH, item.endM, 0, 0);

      const formatted = formatTimeEditFields(item.summary, item.location, item.description);
      events.push({
        id: `demo_w${weekOffset}_${idx}`,
        start,
        end,
        allDay: false,
        ...formatted,
      });
    });
  }

  return events;
}
