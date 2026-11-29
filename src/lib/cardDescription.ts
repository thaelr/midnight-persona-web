import type {WebCharacter} from './types';

/**
 * Author descriptions start with their own `Name, age.` line. The card heading
 * already prints `Name, age`, so only that lead is dropped. The name is matched
 * loosely because it is localized differently from `character.name`; the age
 * must equal the known `age` and is never read back from the text. The rest of
 * the description, including line breaks, is kept verbatim.
 */
function leadPattern(age: number) {
  return new RegExp(`^[ \\t]*[^\\n,،]+[,،][ \\t]*${age}(?!\\d)[ \\t]*[.!][ \\t]*`, 'u');
}

function splitLead(character: WebCharacter, age?: number) {
  if (!age) return null;
  const text = character.description;
  const match = leadPattern(age).exec(text);
  if (!match) return null;
  const rest = text.slice(match[0].length);
  return rest.trim() ? {lead: match[0], rest} : null;
}

export function cardDescription(character: WebCharacter, age?: number) {
  return splitLead(character, age)?.rest ?? character.description;
}

/**
 * The detail screen prints the localized `Name, age` heading and the biography
 * below it. When the description starts with that localized lead, the heading
 * is taken from it so the name stays localized; otherwise the existing
 * `character.name` heading is kept and the full description is shown.
 */
export function characterBiography(character: WebCharacter, age?: number) {
  const heading = `${character.name}${age ? `, ${age}` : ''}`;
  const split = splitLead(character, age);
  if (!split) return {heading, description: character.description};
  const localized = split.lead.trim().replace(/[.!][ \t]*$/u, '').trim();
  return {heading: localized || heading, description: split.rest};
}

const headingTag = /<(b|strong)\b[^>]*>[\s\S]*?<\/\1>/iu;
const namedEntities: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
};

function decodeEntities(value: string) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/giu, (entity, name: string) => {
    if (name[0] === '#') {
      const code = name[1]?.toLowerCase() === 'x'
        ? Number.parseInt(name.slice(2), 16)
        : Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : entity;
    }
    return namedEntities[name.toLowerCase()] ?? entity;
  });
}

/**
 * Telegram mode descriptions embed their own heading (`🌙 <b>Title</b>\nBody`).
 * The row already prints the localized mode name, so only the body after that
 * heading is returned. Tags are converted to text instead of being injected.
 */
export function descriptionBody(html: string) {
  if (!html) return '';
  let body = html;
  const heading = headingTag.exec(html);
  if (heading && !html.slice(0, heading.index).includes('\n')) {
    body = html.slice(heading.index + heading[0].length);
  }
  body = body
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/giu, '\n')
    .replace(/<[^>]*>/gu, '');
  return decodeEntities(body).replace(/^\s+|\s+$/gu, '');
}
