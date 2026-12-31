/** The text of a PDF keeps its pages apart, so a quote can name the page it is on. */
const MARK = /^\[Page (\d+)\]$/gm;

export const joinPages = (pages: string[]) =>
  pages.map((text, i) => `[Page ${i + 1}]\n${text}`.trim()).join("\n\n");

/** Where each page starts. Empty for text that is not from a PDF. */
const marks = (text: string) =>
  [...text.matchAll(MARK)].map((m) => ({
    page: Number(m[1]),
    start: m.index,
    end: m.index + m[0].length,
  }));

export const splitPages = (text: string) =>
  marks(text).map(({ page, end }, i, all) => ({
    page,
    text: text.slice(end, all[i + 1]?.start).trim(),
  }));

export const pageAt = (text: string, at: number): number | undefined =>
  marks(text).findLast((m) => m.start <= at)?.page;

export const startOfPage = (text: string, page: number): number | undefined =>
  marks(text).find((m) => m.page === page)?.start;
