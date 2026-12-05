/**
 * Standaard UGent Ufora-tools lijst en hulpfuncties voor het vastmaken
 * van items uit 'Ufora-tools' en 'Overige tools' aan de blauwe taakbalk.
 */

export const DEFAULT_UFORA_TOOLS = [
  'Opdrachten',
  'Discussies',
  'Enquêtes',
  'Tests',
  'Scores',
  'Koppelingen',
  'Veelgestelde vragen',
  'Checklists',
  'Gebruikers',
  'Voortgang',
];

export const DEFAULT_HOME_HEADER_ITEMS = [
  'Vakken',
  'Aankondigingen',
  'Agenda',
  'Andere',
];

export const DEFAULT_COURSE_HEADER_ITEMS = [
  'Ufora',
  'Inhoud',
  'Agenda',
  'Aankondigingen',
  'Groepen',
  'Ufora-tools',
  'Overige tools',
];

export function mergeToolLists(defaults = [], discovered = []) {
  const seen = new Set();
  const merged = [];
  for (const name of [...defaults, ...discovered]) {
    const clean = (name || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(clean);
  }
  return merged;
}
