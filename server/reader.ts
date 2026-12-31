import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import type { Picture, Source } from "../shared/types.ts";
import { type Image, youtubeId } from "./store.ts";
import { readTranscript } from "./youtube.ts";

/** Everything a source needs except what the agent writes about it. */
export type NewPicture = Picture & { bytes: Uint8Array };
export type ReadPage = {
  kind: Source["kind"];
  text: string | null;
  image: Image | null;
  pictures?: NewPicture[];
  /** Why there is no text. */
  missing?: string;
};
export type Reader = (url: string) => Promise<ReadPage>;

const MAX_BYTES = 8_000_000;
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
  const signal = AbortSignal.timeout(20_000);
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; reader)",
        accept: "text/html,image/*;q=0.9,*/*;q=0.5",
      },
    });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    if (!res.ok) throw new Error(`The page answered with error ${res.status}.`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error("The page is too large to save.");
      chunks.push(chunk);
    }
    return { url, type: res.headers.get("content-type") ?? "", bytes: Buffer.concat(chunks) };
  }
  throw new Error("The page redirects too many times.");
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
export function extract(html: string, base: URL): { text: string; image: string | null } {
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
  const article = new Readability(document as unknown as Document).parse();
  const text = article?.content ? htmlToMarkdown(article.content) : "";
  return {
    text,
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

export const readWeb: Reader = async (address) => {
  const video = youtubeId(new URL(address));
  if (video) {
    // The agent can misremember an address. This lookup fails when there is no such video.
    await download(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${video}`)}`,
    );
    const [said, image] = await Promise.all([
      readTranscript(video),
      downloadImage(`https://i.ytimg.com/vi/${video}/hqdefault.jpg`),
    ]);
    return { kind: "video", ...said, image };
  }
  const { url, type, bytes } = await download(address);
  if (!/html/.test(type))
    throw new Error("Only web pages and YouTube videos can be saved for now.");
  const page = extract(decode(bytes, type), url);
  if (page.text.length < 200)
    throw new Error("This page has almost no readable text. Choose another source.");
  const [inside, image] = await Promise.all([
    keepPictures(page.text, async (link) => (await download(link)).bytes),
    downloadImage(page.image),
  ]);
  return { kind: "page", ...inside, image };
};

export const htmlToMarkdown = (html: string) =>
  new TurndownService({ headingStyle: "atx" })
    .turndown(
      parseHTML(`<html><body>${html}</body></html>`).document.body as unknown as HTMLElement,
    )
    .trim();
