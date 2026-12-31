import { PDFiumLibrary, type PDFiumDocument, type PDFiumPage } from "@hyzyla/pdfium";
import { joinPages } from "../shared/pdf-pages.ts";
import type { Image } from "./store.ts";

const COVER_SIDE = 900;
/** Large enough to read small print and see how a line was drawn. */
const PAGE_SIDE = 1600;
/** Pages read before other work gets a turn. A long book would hold up a running answer. */
const AT_A_TIME = 20;

/** Its message tells the user what is wrong with the file. */
export class PdfError extends Error {}

export type Pdf = {
  pages: number;
  /** Null when no page has text, as with a scan. */
  text: string | null;
  cover: Image;
  title: string | null;
};

export const isPdf = (bytes: Uint8Array) =>
  /^[\s\0\u00ef\u00bb\u00bf]*%PDF-/.test(new TextDecoder("latin1").decode(bytes.subarray(0, 1024)));

async function open<T>(bytes: Uint8Array, work: (doc: PDFiumDocument) => Promise<T>): Promise<T> {
  // Its memory only grows, so each file gets its own and gives it back.
  const library = await PDFiumLibrary.init();
  let doc: PDFiumDocument;
  try {
    doc = await library.loadDocument(bytes);
  } catch (error) {
    throw new PdfError(
      /password/i.test(String(error))
        ? "This PDF is locked with a password. Save a copy without one first."
        : "This PDF is damaged and cannot be opened.",
    );
  }
  try {
    if (!doc.getPageCount()) throw new PdfError("This PDF has no pages.");
    return await work(doc);
  } finally {
    doc.destroy();
  }
}

export const readPdf = (bytes: Uint8Array): Promise<Pdf> =>
  open(bytes, async (doc) => {
    const texts: string[] = [];
    for (let i = 0; i < doc.getPageCount(); i++) {
      const page = doc.getPage(i);
      texts.push(paragraphs(page.getText()));
      page.close();
      if (i % AT_A_TIME === AT_A_TIME - 1) await Bun.sleep(0);
    }
    return {
      pages: texts.length,
      text: texts.some(Boolean) ? joinPages(texts) : null,
      cover: await draw(doc.getPage(0), COVER_SIDE),
      title: realTitle(doc.getMetaText("Title")),
    };
  });

/** One page as a picture. The first is 1. */
export const drawPage = (bytes: Uint8Array, number: number): Promise<Image> =>
  open(bytes, (doc) => draw(doc.getPage(number - 1), PAGE_SIDE));

async function draw(page: PDFiumPage, side: number): Promise<Image> {
  const { originalWidth, originalHeight } = page.getOriginalSize();
  const { width, height, data } = await page.render({
    render: "bitmap",
    scale: Math.min(side / Math.max(originalWidth, originalHeight), 8),
  });
  const image = await new Bun.Image(bitmap(width, height, data)).webp({ quality: 85 }).bytes();
  return { bytes: image, type: "image/webp" };
}

/** Raw pixels as a BMP file, the one format that needs no encoder. */
function bitmap(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const HEADER = 54;
  const file = Buffer.alloc(HEADER + rgba.length);
  file.write("BM");
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(HEADER, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  // Below zero means the first row is the top one.
  file.writeInt32LE(-height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(32, 28);
  file.set(rgba, HEADER);
  for (let i = HEADER; i < file.length; i += 4) {
    const red = file[i]!;
    file[i] = file[i + 2]!;
    file[i + 2] = red;
  }
  return file;
}

const WIDE = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;

/** A Japanese character takes the room of two Latin ones. */
const widthOf = (line: string) => [...line].reduce((sum, c) => sum + (WIDE.test(c) ? 2 : 1), 0);

const SPLIT = "\u00ad";

/** A PDF breaks every line at the edge of the page. This puts the sentences back together. */
export function paragraphs(text: string): string {
  const lines = text
    // Marks a word that was split over two lines.
    .replaceAll("\x02", SPLIT)
    .replaceAll("\ufffe", SPLIT)
    .split(/\r?\n/)
    .map((line) =>
      line
        .replaceAll("\t", " ")
        .replace(/\p{Cc}/gu, "")
        .trim(),
    )
    .filter(Boolean);
  const longest = Math.max(0, ...lines.map(widthOf));
  let all = "";
  lines.forEach((line, i) => {
    const last = lines[i - 1];
    if (last === undefined) all = line;
    else if (last.endsWith(SPLIT)) all = all.slice(0, -1) + line;
    else if (widthOf(last) < longest * 0.7 || /^([•‣▪–*-]|\d+[.)])\s/.test(line))
      all += `\n${line}`;
    else all += (WIDE.test(last.at(-1)!) && WIDE.test(line[0]!) ? "" : " ") + line;
  });
  return all.replaceAll(SPLIT, "");
}

/** Many programs leave their own name or the file's name as the title. */
const realTitle = (title: string | null) => {
  const name = title?.trim() ?? "";
  const made = /^(untitled|about:|microsoft|print|slide \d|document\d*$)|\.\w{2,5}$/i;
  return name.length > 3 && !made.test(name) ? name.slice(0, 200) : null;
};
