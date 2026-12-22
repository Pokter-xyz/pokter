/**
 * Shorten text at a word boundary, and say that it was shortened.
 *
 * Profiles cut operator text with a bare `slice`, so a skill description
 * could stop mid-word with no sign anything was missing. A cut now ends on
 * the last whole word that fits and carries an ellipsis.
 */
export function clipAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const space = head.search(/\s\S*$/);
  // A single long token (a URL, a hash) has no word boundary to keep.
  const cut = space > max * 0.6 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s,;:.]+$/, '')}…`;
}

/**
 * The first complete thought of a description, for the line under a name: up
 * to the first full stop, colon or semicolon when that is short enough to
 * stand alone, otherwise the last comma or word that fits, marked as cut.
 * A title on a line of its own is passed over, since the name is already
 * there, and so are links.
 */
export function openingThought(text: string, max = 130): string {
  const paragraphs = text
    .replace(/https?:\/\/\S+/g, '')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const titled = paragraphs.length > 1 && paragraphs[0].length <= 60 && !/[.!?:;]$/.test(paragraphs[0]);
  const flat = paragraphs.slice(titled ? 1 : 0).join(' ');
  const end = flat.slice(0, max).search(/(?<=\S{2})[.:;!?](?=\s)/);
  if (end >= 24) return /[.!?]/.test(flat[end]) ? flat.slice(0, end + 1) : `${flat.slice(0, end)}.`;
  if (flat.length <= max) return flat;
  const comma = flat.slice(0, max).lastIndexOf(', ');
  return comma >= 60 ? `${flat.slice(0, comma)}…` : clipAtWord(flat, max);
}
