export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'cite'; pages: number[]; label: string };

// Matches "[p. 14]", "[p. 2, 5]", "[pp. 3-4]" as the model writes them.
const CITATION = /\[\s*pp?\.\s*(\d+(?:\s*(?:,|–|-|&|and)\s*\d+)*)\s*\]/gi;

/**
 * Splits an answer into plain text and page citations, so citations can become links.
 * Pages outside 1..pageCount (a model can invent them) stay as plain text, not links.
 */
export function splitCitations(text: string, pageCount: number): Segment[] {
  const segments: Segment[] = [];
  const pushText = (chunk: string) => segments.push(...formatInline(chunk));
  let last = 0;

  for (const match of text.matchAll(CITATION)) {
    const index = match.index ?? 0;
    const pages = [...new Set((match[1].match(/\d+/g) ?? []).map(Number))];
    const valid = pages.length > 0 && pages.every((p) => p >= 1 && p <= pageCount);
    if (!valid) continue;

    if (index > last) pushText(text.slice(last, index));
    segments.push({ kind: 'cite', pages, label: `p. ${pages.join(', ')}` });
    last = index + match[0].length;
  }

  if (last < text.length) pushText(text.slice(last));
  return segments;
}

// **bold**, *italic* (not a "* " bullet), `code`
const INLINE = /(\*\*[^*\n]+\*\*|(?<![*\w])\*(?=\S)[^*\n]*\S\*(?![*\w])|`[^`\n]+`)/;

/**
 * Turns **bold** and `code` into their own segments. Everything is rendered as text nodes,
 * never as HTML, so model or document text cannot inject markup.
 */
export function formatInline(text: string): Segment[] {
  return text
    .split(INLINE)
    .filter((part) => part !== '')
    .map((part): Segment => {
      if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return { kind: 'bold', text: part.slice(2, -2) };
      if (part.length > 2 && part.startsWith('*') && part.endsWith('*') && !part.startsWith('**')) return { kind: 'italic', text: part.slice(1, -1) };
      if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return { kind: 'code', text: part.slice(1, -1) };
      return { kind: 'text', text: part };
    });
}
