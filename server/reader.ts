import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import { MAX_ADDED, type Picture, type Source, type TranscriptLanguage } from "../shared/types.ts";
import { isPdf, readPdf } from "./pdf.ts";
import { type Image, type Original, youtubeId } from "./store.ts";
import { readTranscript, type Said } from "./youtube.ts";

/** Everything a source needs except what the agent writes about it. */
export type NewPicture = Picture & { bytes: Uint8Array };
export type ReadPage = {
  kind: Source["kind"];
  text: string | null;
  image: Image | null;
  pictures?: NewPicture[];
  /** What it calls itself. */
  title?: string | null;
  /** The file itself and its number of pages, for a PDF. */
  original?: Original;
  pages?: number;
  /** Why there is no text. */
  missing?: string;
  /** Set when its words can still come through the user's PC. */
  later?: Said["later"];
};
/** The language is for a video whose transcript the user wants in that one and no other. */
export type Reader = (url: string, language?: TranscriptLanguage) => Promise<ReadPage>;
/** The words on a page, or null when it has none to read. Cheaper than a Reader, which also gets the pictures. */
export type Look = (url: string) => Promise<string | null>;

/** There is no page at the address. */
export class Gone extends Error {}

/** The page is there, but its words cannot be had. The link can still be worth keeping. */
export class Unreadable extends Error {}

const MAX_BYTES = 8 * 1024 * 1024;
const PATIENCE = 20_000;
/** A book takes longer than a page. */
const PDF_PATIENCE = 120_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 127],
  ["fc00::", 7],
  ["fe80::", 10],
] as const)
  PRIVATE.addSubnet(net, bits, "ipv6");

/** Web pages can talk the agent into fetching an address, so the home network stays out of reach. */
export async function assertPublic(url: URL) {
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new Error("Only web links can be saved.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (addresses.some((a) => PRIVATE.check(a, isIP(a) === 6 ? "ipv6" : "ipv4")))
    throw new Error("That address is on a private network.");
}

async function download(address: string): Promise<{ url: URL; type: string; bytes: Uint8Array }> {
  let url = new URL(address);
  const stop = new AbortController();
  const late = (after: number) =>
    setTimeout(() => stop.abort(new Error("The page took too long to answer.")), after);
  let timer = late(PATIENCE);
  try {
    for (let hop = 0; hop < 6; hop++) {
      await assertPublic(url);
      const res = await fetch(url, {
        redirect: "manual",
        signal: stop.signal,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; reader)",
          accept: "text/html,application/pdf,image/*;q=0.9,*/*;q=0.5",
        },
      });
      const next = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && next) {
        url = new URL(next, url);
        continue;
      }
      if (!res.ok) {
        const gone = res.status === 404 || res.status === 410;
        throw new (gone ? Gone : Unreadable)(
          gone
            ? "There is no page at this address."
            : `The page answered with error ${res.status}.`,
        );
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      let most = MAX_BYTES;
      for await (const chunk of res.body ?? []) {
        if (!size && isPdf(chunk)) {
          most = MAX_ADDED;
          clearTimeout(timer);
          timer = late(PDF_PATIENCE);
        }
        size += chunk.length;
        if (size > most) throw new Unreadable(`It is larger than ${most / 1024 / 1024} MB.`);
        chunks.push(chunk);
      }
      return { url, type: res.headers.get("content-type") ?? "", bytes: Buffer.concat(chunks) };
    }
    throw new Error("The page redirects too many times.");
  } finally {
    clearTimeout(timer);
  }
}

/** Older Japanese pages are often Shift_JIS or EUC-JP, named in the header or in a meta tag. */
export function decode(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const charset =
    contentType.match(/charset=["']?([\w-]+)/i)?.[1] ??
    head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(charset as Bun.Encoding).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const MAX_PICTURES = 20;
/** Smaller than this is an icon, a face or a line between parts. */
const MIN_SIDE = 150;

async function readPicture(bytes: Uint8Array) {
  const { width, height } = await new Bun.Image(bytes).metadata();
  if (Math.min(width, height) < MIN_SIDE) return null;
  const small = await new Bun.Image(bytes, { maxPixels: 100_000_000 })
    .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .bytes();
  const size = await new Bun.Image(small).metadata();
  return { bytes: small, type: "image/webp", width: size.width, height: size.height };
}

/** Keeps the pictures of an article, and points its text at them. One that cannot be read leaves the text. */
export async function keepPictures(
  text: string,
  fetchBytes: (address: string) => Promise<Uint8Array>,
): Promise<{ text: string; pictures: NewPicture[] }> {
  const IMAGE = /!\[([^\]]*)\]\((\S*?)(?:\s+"[^"]*")?\)/g;
  const captions = new Map<string, string>();
  for (const [, caption, link] of text.matchAll(IMAGE))
    if (link && !captions.get(link)) captions.set(link, caption!.trim());
  const wanted = [...captions].slice(0, MAX_PICTURES);
  const found = await Promise.all(
    wanted.map(async ([address, caption]) => {
      try {
        const picture = await readPicture(await fetchBytes(address));
        return picture && { address, caption: caption.slice(0, 200), ...picture };
      } catch {
        return null;
      }
    }),
  );
  const kept = found.filter((p) => p !== null);
  const numbers = new Map(kept.map((p, i) => [p.address, i + 1]));
  return {
    text: text.replace(IMAGE, (_, caption: string, link: string) =>
      numbers.has(link) ? `![${caption}](picture:${numbers.get(link)})` : "",
    ),
    pictures: kept.map(({ bytes, type, width, height, caption }) => ({
      caption,
      width,
      height,
      type,
      bytes,
    })),
  };
}

/** The article as Markdown, without menus and ads, plus the address of its main picture. */
export function extract(
  html: string,
  base: URL,
): { text: string; image: string | null; title: string | null } {
  const { document } = parseHTML(html);
  const absolute = (value: string | null | undefined) => {
    try {
      return value ? new URL(value, base).href : null;
    } catch {
      return null;
    }
  };
  // Many pages load a picture only when it scrolls into view, and keep its address elsewhere until then.
  for (const img of document.querySelectorAll("img")) {
    const largest = (img.getAttribute("data-srcset") ?? img.getAttribute("srcset"))
      ?.split(/,\s+/)
      .map((option) => option.trim().split(/\s+/))
      .toSorted((a, b) => parseFloat(b[1] ?? "1") - parseFloat(a[1] ?? "1"))[0]?.[0];
    const late =
      ["data-src", "data-lazy-src", "data-original"]
        .map((name) => img.getAttribute(name))
        .find(Boolean) ?? largest;
    if (late) img.setAttribute("src", late);
    for (const name of ["srcset", "data-srcset"]) img.removeAttribute(name);
  }
  for (const [selector, attribute] of [
    ["a[href]", "href"],
    ["img[src]", "src"],
  ]) {
    for (const el of document.querySelectorAll(selector))
      el.setAttribute(attribute, absolute(el.getAttribute(attribute)) ?? "");
  }
  const image = absolute(
    document
      .querySelector('meta[property="og:image"], meta[name="twitter:image"]')
      ?.getAttribute("content"),
  );
  const named = document.querySelector('meta[property="og:title"]')?.getAttribute("content");
  const article = new Readability(document as unknown as Document).parse();
  const text = article?.content ? htmlToMarkdown(article.content) : "";
  return {
    text,
    title: (named || article?.title)?.trim().slice(0, 200) || null,
    image: image ?? article?.content?.match(/<img[^>]+src="(https?:[^"]+)"/)?.[1] ?? null,
  };
}

/** A missing picture never stops a source from being saved. */
async function downloadImage(address: string | null): Promise<Image | null> {
  if (!address) return null;
  try {
    const { type, bytes } = await download(address);
    const mime = type.split(";")[0].trim();
    return IMAGE_TYPES.includes(mime) ? { bytes, type: mime } : null;
  } catch {
    return null;
  }
}

const fileName = (url: URL) => {
  const last = url.pathname.split("/").findLast(Boolean) ?? url.hostname;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

export async function pdfPage(bytes: Uint8Array, name: string): Promise<ReadPage> {
  const { text, pages, cover, title } = await readPdf(bytes);
  return {
    kind: "pdf",
    text,
    image: cover,
    title,
    pages,
    original: { name: /\.pdf$/i.test(name) ? name : `${name}.pdf`, bytes },
    ...(text === null && { missing: "Its pages are pictures without text, as in a scan." }),
  };
}

export const readWeb: Reader = async (address, language) => {
  const video = youtubeId(new URL(address));
  if (video) {
    // The agent can misremember an address. This lookup fails when there is no such video.
    const about = await download(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${video}`)}`,
    );
    const { title } = JSON.parse(new TextDecoder().decode(about.bytes)) as { title?: string };
    const [said, image] = await Promise.all([
      readTranscript(video, language),
      downloadImage(`https://i.ytimg.com/vi/${video}/hqdefault.jpg`),
    ]);
    return { kind: "video", ...said, image, title };
  }
  const { url, type, bytes } = await download(address);
  if (isPdf(bytes)) return pdfPage(bytes, fileName(url));
  if (!/html/.test(type))
    throw new Error("Only web pages, PDFs and YouTube videos can be saved from a link.");
  const page = extract(decode(bytes, type), url);
  if (page.text.length < 200) throw new Unreadable("This page has almost no readable text.");
  const [inside, image] = await Promise.all([
    keepPictures(page.text, async (link) => (await download(link)).bytes),
    downloadImage(page.image),
  ]);
  return { kind: "page", ...inside, image, title: page.title };
};

export const lookAtWeb: Look = async (address) => {
  const { type, bytes } = await download(address);
  if (!/html/.test(type)) return null;
  const { document } = parseHTML(decode(bytes, type));
  // Many job pages are built by a script, and keep the vacancy as data for search engines.
  const data = [...document.querySelectorAll('script[type="application/ld+json"]')].map(
    (s) => s.textContent,
  );
  for (const el of document.querySelectorAll("script, style")) el.remove();
  return [document.title, document.body?.textContent, ...data].join(" ").replaceAll(/\s+/g, " ");
};

export const htmlToMarkdown = (html: string) =>
  new TurndownService({ headingStyle: "atx" })
    .turndown(
      parseHTML(`<html><body>${html}</body></html>`).document.body as unknown as HTMLElement,
    )
    .trim();
