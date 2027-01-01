import { type Added, MAX_ADDED } from "../shared/types.ts";
import { type Reader, type ReadPage, Unreadable, pdfPage } from "./reader.ts";
import type { NewSource, Store } from "./store.ts";
import { readUpload, UploadError } from "./uploads.ts";
import { PdfError } from "./pdf.ts";

/** What the user puts in the library themselves. It is theirs, so nothing here judges whether it is worth keeping. */
const BY_USER = { reason: "You added this yourself.", labels: [], folder: null };

/** A book as plain text is about this long. */
const MAX_TEXT = 2_000_000;

export async function addFile(store: Store, spaceId: string, file: File): Promise<Added> {
  if (file.size > MAX_ADDED)
    throw new UploadError(`${file.name} is larger than ${MAX_ADDED / 1024 / 1024} MB.`);
  const upload = await readUpload(file, MAX_TEXT);
  const { name, bytes } = upload;
  if (upload.kind === "recording")
    throw new UploadError(
      `Send ${name} in the chat and ask to keep it. Gemini then writes down what is in it, so you can find it later.`,
    );
  const fileHash = hashOf(bytes);
  const title = name.replace(/\.[^.]{1,5}$/, "").trim() || name;
  let page: Omit<NewSource, "url" | "title" | keyof typeof BY_USER>;
  if (upload.kind === "image")
    page = { kind: "image", text: null, image: { bytes, type: "image/webp" } };
  else if (upload.kind === "text")
    page = { kind: "file", text: upload.text, image: null, original: { name, bytes } };
  else
    try {
      page = await pdfPage(bytes, name);
    } catch (error) {
      throw error instanceof PdfError ? new UploadError(error.message) : error;
    }
  // Nothing is awaited from here on, so the same file sent twice at once is still kept once.
  const same = store.sourceByFile(spaceId, fileHash);
  if (same) return already(store, spaceId, same);
  return {
    source: store.saveSource(spaceId, { ...page, ...BY_USER, title, url: null, fileHash }),
    already: false,
  };
}

/** Keeps at least the link when the page is there but cannot be read. */
export async function addLink(
  store: Store,
  reader: Reader,
  spaceId: string,
  url: string,
): Promise<Added> {
  const same = store.sourceByUrl(spaceId, url);
  if (same) return already(store, spaceId, same);
  const { hostname, pathname } = new URL(url);
  let page: ReadPage;
  try {
    page = await reader(url);
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    page = { kind: "page", text: null, image: null, missing: error.message };
  }
  const title =
    page.title || `${hostname.replace(/^www\./, "")}${pathname.replace(/\/$/, "")}`.slice(0, 200);
  return {
    source: store.saveSource(spaceId, { ...page, ...BY_USER, title, url }),
    already: false,
    ...(page.text === null && { missing: page.missing }),
  };
}

const already = (store: Store, spaceId: string, source: Added["source"]): Added => ({
  source: source.here ? source : store.share(spaceId, source, null),
  already: true,
});

export const hashOf = (bytes: Uint8Array) =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

/** People paste links without the start, or with words around them. */
export function linkIn(text: string): string | null {
  const word = text.trim().match(/https?:\/\/\S+/i)?.[0] ?? text.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(word) ? word : `https://${word}`);
    return /^[^.]+(\.[^.]+)+$/.test(url.hostname) && !/\s/.test(word) ? url.href : null;
  } catch {
    return null;
  }
}
