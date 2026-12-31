// Search reads every saved text. A personal library is small enough for that, and unlike SQLite's
// full-text index it finds Japanese words of any length.

export const normalize = (text: string) => text.normalize("NFKC").toLowerCase();

const words = new Intl.Segmenter("ja", { granularity: "word" });
const STOP = new Set(
  "a an and are about at can did do does find for from had has have how i in is it me my of on one or saved show that the there thing this to was we were what when where which who why with you".split(
    " ",
  ),
);
const ONE_KANA = /^[\p{Script=Hiragana}\p{Script=Katakana}]$/u;

export function searchTerms(query: string): string[] {
  const all = [...words.segment(normalize(query))]
    .filter((s) => s.isWordLike)
    .map((s) => s.segment);
  const useful = all.filter((w) => !STOP.has(w) && !ONE_KANA.test(w));
  return [...new Set(useful.length ? useful : all)];
}

export type Searchable = { heading: string; body: string };

/** Best match first. Rare words count for more, and so do words in the title, labels or reason. */
export function rank<T extends Searchable>(docs: T[], query: string): T[] {
  const terms = searchTerms(query);
  const weights = terms.map((term) => {
    const found = docs.filter((d) => d.heading.includes(term) || d.body.includes(term)).length;
    return Math.log(1 + docs.length / Math.max(found, 1));
  });
  return docs
    .map((doc) => {
      const score = terms.reduce(
        (sum, term, i) =>
          sum + weights[i] * (doc.heading.includes(term) ? 3 : doc.body.includes(term) ? 1 : 0),
        0,
      );
      return { doc, score };
    })
    .filter((x) => x.score > 0)
    .toSorted((a, b) => b.score - a.score)
    .map((x) => x.doc);
}

const PAGE_MARK = "\n[Page ";

/** Text cut where its paragraphs end, so a piece still makes sense alone. In a PDF a piece never runs over to the next page. `start` is where it sits. */
export function pieces(text: string, length = 600): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + length);
    if (end < text.length) {
      const breaks = ["\n\n", "\n", "。", ". ", " "].map(
        (mark) => [text.lastIndexOf(mark, end - mark.length), mark] as const,
      );
      const best = breaks.find(([at]) => at > start + length / 3);
      if (best) end = best[0] + best[1].length;
    }
    const nextPage = text.indexOf(PAGE_MARK, start + 1);
    if (nextPage > 0 && nextPage < end) end = nextPage + 1;
    if (text.slice(start, end).trim()) out.push({ text: text.slice(start, end).trim(), start });
    start = end;
  }
  return out;
}

/** The pieces of one text that answer the query best, in reading order. */
export const passages = (text: string, query: string, limit: number) =>
  rank(
    pieces(text).map((piece) => ({ piece, heading: "", body: normalize(piece.text) })),
    query,
  )
    .slice(0, limit)
    .map((x) => x.piece)
    .toSorted((a, b) => a.start - b.start);

/** The part of the text around the first matching word. */
export function excerpt(text: string, query: string, length = 200): string {
  // Markdown marks are noise in a one-line preview.
  const flat = text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#+|>|[-*+])\s+/gm, "")
    .replace(/[*`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const lower = flat.toLowerCase();
  const at = Math.min(
    ...searchTerms(query)
      .map((t) => lower.indexOf(t))
      .filter((i) => i >= 0),
    flat.length,
  );
  if (at === flat.length) return flat.slice(0, length);
  const start = Math.max(0, at - length / 4);
  return (
    (start ? "…" : "") +
    flat.slice(start, start + length) +
    (start + length < flat.length ? "…" : "")
  );
}
