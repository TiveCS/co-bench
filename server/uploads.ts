import mammoth from "mammoth";
import { isPdf } from "./pdf.ts";
import { htmlToMarkdown } from "./reader.ts";
import { recordingType } from "./recordings.ts";

/** A file the user attached, in the one form that is both kept and given to the agent. */
export type Upload = { name: string; bytes: Uint8Array } & (
  | { kind: "image"; width: number; height: number }
  | { kind: "pdf" }
  | { kind: "recording"; mime: string }
  | { kind: "text"; text: string }
);

export type Recording = Extract<Upload, { kind: "recording" }>;

/** Its message tells the user what to do instead. */
export class UploadError extends Error {}

export const MAX_FILES = 10;
/** Claude takes 32 MB per message, and sending a file makes it a third larger. */
export const MAX_BYTES = 20_000_000;
/** Google takes 20 MB per message with everything in it, and sending a file makes it a third larger. */
export const MAX_RECORDING = 14_000_000;
const MAX_TEXT = 100_000;
const MAX_SIDE = 2000;

const startsWith = (bytes: Uint8Array, start: string) =>
  start === new TextDecoder("latin1").decode(bytes.subarray(0, start.length));

/** What a file is comes from its content. Its name and declared type can be wrong. */
export async function readUpload(file: File, maxText = MAX_TEXT): Promise<Upload> {
  const { name } = file;
  const bytes = await file.bytes();
  if (!bytes.length) throw new UploadError(`${name} is empty.`);
  const image = await readImage(name, bytes);
  if (image) return image;
  if (isPdf(bytes)) return { name, bytes, kind: "pdf" };
  const mime = recordingType(bytes);
  if (mime) {
    if (bytes.length > MAX_RECORDING)
      throw new UploadError(
        `${name} is larger than ${MAX_RECORDING / 1e6} MB, which is the most Gemini takes. Send a shorter part of it.`,
      );
    return { name, bytes, kind: "recording", mime };
  }
  const text = startsWith(bytes, "PK") ? await wordText(name, bytes) : plainText(bytes);
  if (text === null)
    throw new UploadError(
      `${name} can't be read. Photos, PDF, Word (.docx), text, sound (MP3, M4A, WAV) and video (MP4, WebM) work. Save other documents as PDF first.`,
    );
  if (!text.trim()) throw new UploadError(`${name} has no text in it.`);
  return { name, bytes, kind: "text", text: shortened(text, maxText) };
}

async function readImage(name: string, bytes: Uint8Array): Promise<Upload | null> {
  const open = () => new Bun.Image(bytes, { maxPixels: 100_000_000 });
  try {
    await open().metadata();
  } catch {
    return null;
  }
  try {
    const small = await open()
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .bytes();
    const { width, height } = await new Bun.Image(small).metadata();
    return { name, bytes: small, kind: "image", width, height };
  } catch {
    throw new UploadError(`${name} can't be opened here. Save it as JPG or PNG and try again.`);
  }
}

async function wordText(name: string, bytes: Uint8Array): Promise<string | null> {
  if (!name.toLowerCase().endsWith(".docx")) return null;
  try {
    const { value } = await mammoth.convertToHtml(
      { buffer: Buffer.from(bytes) },
      { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
    );
    return htmlToMarkdown(value);
  } catch {
    return null;
  }
}

/** Older Japanese files are often Shift_JIS, and Windows can save UTF-16. */
function plainText(bytes: Uint8Array): string | null {
  const encodings = bytes[0] === 0xff && bytes[1] === 0xfe ? ["utf-16le"] : ["utf-8", "shift_jis"];
  for (const encoding of encodings) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      if (!text.includes("\0")) return text;
    } catch {
      // Not this encoding.
    }
  }
  return null;
}

const shortened = (text: string, max: number) =>
  text.length > max
    ? `${text.slice(0, max)}\n\n[The file is longer. Only this first part was given to you, so say so.]`
    : text;
