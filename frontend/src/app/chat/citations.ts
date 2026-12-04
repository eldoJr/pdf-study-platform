export type Segment = { kind: 'text'; text: string } | { kind: 'cite'; pages: number[]; label: string };

// Matches "[p. 14]", "[p. 2, 5]", "[pp. 3-4]" as the model writes them.
const CITATION = /\[\s*pp?\.\s*(\d+(?:\s*(?:,|–|-|&|and)\s*\d+)*)\s*\]/gi;

/**
 * Splits an answer into plain text and page citations, so citations can become links.
 * Pages outside 1..pageCount (a model can invent them) stay as plain text, not links.
 */
export function splitCitations(text: string, pageCount: number): Segment[] {
  const segments: Segment[] = [];
  let last = 0;

  for (const match of text.matchAll(CITATION)) {
    const index = match.index ?? 0;
    const pages = [...new Set((match[1].match(/\d+/g) ?? []).map(Number))];
    const valid = pages.length > 0 && pages.every((p) => p >= 1 && p <= pageCount);
    if (!valid) continue;

    if (index > last) segments.push({ kind: 'text', text: text.slice(last, index) });
    segments.push({ kind: 'cite', pages, label: `p. ${pages.join(', ')}` });
    last = index + match[0].length;
  }

  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) });
  return segments;
}
