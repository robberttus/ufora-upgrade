/**
 * Hulpfuncties voor het normaliseren en valideren van TimeEdit / iCal-links.
 */

export function normalizeIcalUrl(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') {
    return null;
  }
  let cleaned = rawInput.trim();
  if (!cleaned) return null;

  // Verwijder eventuele aanhalingstekens of spaties rondom een geplakte link
  cleaned = cleaned.replace(/^["'<]+|[>"']+$/g, '').trim();

  // webcal:// en webcals:// omzetten naar https://
  if (/^webcals?:\/\//i.test(cleaned)) {
    cleaned = cleaned.replace(/^webcals?:\/\//i, 'https://');
  } else if (!/^https?:\/\//i.test(cleaned)) {
    // Als iemand "cloud.timeedit.net/..." zonder https:// plakt
    if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(cleaned)) {
      cleaned = 'https://' + cleaned;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Genereert kandidaat-URL's om op te halen.
 * Als iemand per ongeluk een TimeEdit .html-link uit de adresbalk kopieert,
 * proberen we automatisch ook de bijbehorende .ics-variant.
 */
export function getCandidateIcalUrls(rawInput) {
  const normalized = normalizeIcalUrl(rawInput);
  if (!normalized) return [];

  const candidates = [];
  const parsed = new URL(normalized);

  const isTimeEdit = /timeedit\.net$/i.test(parsed.hostname);
  if (isTimeEdit && /\.html?$/i.test(parsed.pathname)) {
    const icsUrl = new URL(parsed.toString());
    icsUrl.pathname = icsUrl.pathname.replace(/\.html?$/i, '.ics');
    candidates.push(icsUrl.toString());
  }

  candidates.push(normalized);

  // Als http:// gebruikt werd, probeer ook https://
  if (parsed.protocol === 'http:') {
    const httpsUrl = normalized.replace(/^http:\/\//i, 'https://');
    if (!candidates.includes(httpsUrl)) {
      candidates.unshift(httpsUrl);
    }
  }

  return [...new Set(candidates)];
}

export function getOriginPattern(urlString) {
  try {
    const parsed = new URL(urlString);
    return `${parsed.origin}/*`;
  } catch {
    return null;
  }
}

export function isKnownHost(urlString) {
  try {
    const { hostname } = new URL(urlString);
    return (
      hostname === 'ufora.ugent.be' ||
      hostname === 'oasis.ugent.be' ||
      hostname === 'cloud.timeedit.net' ||
      hostname.endsWith('.timeedit.net') ||
      hostname.endsWith('.ugent.be')
    );
  } catch {
    return false;
  }
}
