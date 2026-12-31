import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addFile, addLink, linkIn } from "../server/adding.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { paragraphs } from "../server/pdf.ts";
import { pdfPage, type Reader, Unreadable } from "../server/reader.ts";
import { Store } from "../server/store.ts";
import { startTurn } from "./start-turn.ts";
import { MAX_ADDED } from "../shared/types.ts";
import { readUpload } from "../server/uploads.ts";

let dir: string;
let store: Store;
let space: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-add-"));
  store = new Store(dir);
  space = store.createSpace("Drawing", "learn").id;
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const fixture = async (name: string, as = name) =>
  new File([await Bun.file(join(import.meta.dir, "fixtures", name)).bytes()], as);
const toolsFor = (id: string, reader: Reader = () => Promise.reject(new Error("no web"))) =>
  new LibraryTools(store, reader, id, () => {});

test("a PDF is read page by page, and its pages can be looked at", async () => {
  const { source } = await addFile(store, space, await fixture("hands.pdf", "My hands.pdf"));
  expect(source).toMatchObject({
    kind: "pdf",
    title: "My hands",
    pages: 2,
    folder: null,
    hasCopy: true,
    hasImage: true,
  });
  const tools = toolsFor(space);
  expect(tools.read(source.id)).toStartWith(
    "[Page 1]\nHands for beginners\nThe palm is one flat box.",
  );
  expect(tools.read(source.id, { page: 2 })).toStartWith("[Page 2]\n手のひら");
  expect(tools.read(source.id, { start: 60 })).toStartWith("[Page 1, continued]\n");
  expect(() => tools.read(source.id, { page: 3 })).toThrow("no 3");
  // A line broken at the edge of the page is one sentence again, in both languages.
  expect(store.text(source)).toContain("starts at the wrist, so it moves");
  expect(store.text(source)).toContain("手首から始まります。");

  const [hit] = JSON.parse(tools.search("knuckles curve")) as { passages: { page: number }[] }[];
  expect(hit!.passages.at(-1)!.page).toBe(2);

  const page = await tools.picture(source.id, 2);
  const { width, height } = await new Bun.Image(page!.bytes).metadata();
  expect(height).toBeGreaterThan(width);
  expect(tools.picture(source.id, 3)).rejects.toThrow("2 pages, and no 3");
  const step = { title: "Box", text: "Draw it.", sourceId: source.id };
  const steps = (picture: number) =>
    tools.card({ kind: "steps", title: "Hand", steps: [{ ...step, picture }] } as never);
  expect(() => steps(3)).toThrow();
  expect(steps(2)).toContain("Card id");
  expect((await store.original(source))!.bytes).toEqual(await (await fixture("hands.pdf")).bytes());
});

test("a scan has no words, but the agent can look at it", async () => {
  const { source } = await addFile(store, space, await fixture("scan.pdf"));
  expect(source).toMatchObject({ hasCopy: false, pages: 2 });
  expect(toolsFor(space).read(source.id)).toContain("pictures without text");
  expect(await toolsFor(space).picture(source.id, 1)).not.toBeNull();
});

test("files that cannot be kept say why, by name", async () => {
  const locked = await fixture("locked.pdf");
  expect(addFile(store, space, locked)).rejects.toThrow("This PDF is locked");
  expect(addFile(store, space, new File(["%PDF-1.7 junk"], "torn.pdf"))).rejects.toThrow("damaged");
  expect(
    addFile(store, space, new File([new Uint8Array(MAX_ADDED + 1)], "huge.pdf")),
  ).rejects.toThrow("huge.pdf is larger than 48 MB");
  expect(store.sources(space)).toEqual([]);
});

test("the same file is kept once, also at the same moment, after deleting, and from another space", async () => {
  const twice = await Promise.all([
    addFile(store, space, await fixture("hands.pdf")),
    addFile(store, space, await fixture("hands.pdf", "copy.pdf")),
  ]);
  expect(twice.map((a) => a.already).toSorted()).toEqual([false, true]);
  const { source } = twice[0]!;
  store.remove(space, source.id);
  expect(store.sources(space)).toEqual([]);
  expect((await addFile(store, space, await fixture("hands.pdf"))).source.id).toBe(source.id);

  const other = store.createSpace("Anatomy", "learn").id;
  const shared = await addFile(store, other, await fixture("hands.pdf"));
  expect(shared).toMatchObject({ already: true, source: { id: source.id, here: true } });
  expect(store.sources(other).length).toBe(1);

  // The agent keeping the same file from the chat finds it too.
  const turn = startTurn(store, space, "Keep this", [
    await readUpload(await fixture("hands.pdf", "again.pdf")),
  ]);
  const about = { title: "T", reason: "R", labels: [], folder: "Hands", text: "What I saw" };
  expect(await toolsFor(space).saveFile({ id: turn.attachments[0]!.id, ...about })).toContain(
    "Already in the library",
  );
});

test("a PDF from the chat is kept with its own words and opens again", async () => {
  const turn = startTurn(store, space, "Keep this", [
    await readUpload(await fixture("hands.pdf")),
    await readUpload(await fixture("locked.pdf")),
  ]);
  const about = { title: "T", reason: "R", labels: [], folder: "Hands", text: "What I saw" };
  for (const { id } of turn.attachments) await toolsFor(space).saveFile({ id, ...about });
  const [locked, hands] = store.sources(space);
  expect(hands).toMatchObject({ kind: "pdf", pages: 2 });
  expect(store.text(hands!)).toContain("[Page 2]");
  expect((await store.original(hands!))!.name).toBe("hands.pdf");
  expect(store.text(locked!)).toBe("What I saw");
});

test("pictures and text files can be added without the agent", async () => {
  const photo = new File(
    [(await new Bun.Image(await toBytes()).png().bytes()) as BlobPart],
    "goal.png",
  );
  const { source } = await addFile(store, space, photo);
  expect(source).toMatchObject({ kind: "image", title: "goal", hasImage: true, hasCopy: false });
  expect(toolsFor(space).read(source.id)).toContain("own picture");
  const notes = await addFile(store, space, new File(["Boxes first"], "notes.md"));
  expect(notes.source).toMatchObject({ kind: "file", original: "notes.md", hasCopy: true });
});
const toBytes = async () =>
  (await pdfPage(await (await fixture("scan.pdf")).bytes(), "x")).image!.bytes;

test("a link is kept under its own title, and at least as a link when it cannot be read", async () => {
  const pdf = await (await fixture("hands.pdf")).bytes();
  const reader: Reader = async (url) => {
    if (url.endsWith(".pdf")) return pdfPage(pdf, "hands.pdf");
    if (url.endsWith("closed")) throw new Unreadable("The page answered with error 403.");
    if (url.endsWith("gone")) throw new Error("There is no page at this address.");
    return { kind: "page", text: "Words", image: null, title: "How to draw" };
  };
  const add = (url: string) => addLink(store, reader, space, url);
  expect((await add("https://a.example/lesson")).source.title).toBe("How to draw");
  expect((await add("https://a.example/lesson?utm_source=x")).already).toBe(true);
  expect((await add("https://a.example/hands.pdf")).source).toMatchObject({
    title: "Hands for beginners",
    kind: "pdf",
    original: "hands.pdf",
  });
  expect(await add("https://www.a.example/closed")).toMatchObject({
    missing: "The page answered with error 403.",
    source: { title: "a.example/closed", hasCopy: false },
  });
  expect(add("https://a.example/gone")).rejects.toThrow("no page");

  // The agent's own title wins over the one in the file.
  const other = store.createSpace("Agent", "learn").id;
  await toolsFor(other, reader).save({
    url: "https://b.example/hands.pdf",
    title: "Boxes for hands",
    reason: "R",
    labels: [],
    folder: "Hands",
  });
  expect(store.sources(other)[0]).toMatchObject({ title: "Boxes for hands", pages: 2 });
});

test("finds the link in what people paste", () => {
  expect(linkIn("example.com/a")).toBe("https://example.com/a");
  expect(linkIn("Look: https://example.com/a and this")).toBe("https://example.com/a");
  for (const bad of ["hands", "how to draw", "http://", "javascript:alert(1)"])
    expect(linkIn(bad)).toBeNull();
});

test("sentences are put back together, and lists stay lists", () => {
  expect(
    paragraphs("The first line is as long as this\r\nand it goes on\r\n1. One\r\n2. Two"),
  ).toBe("The first line is as long as this and it goes on\n1. One\n2. Two");
  expect(paragraphs("this word is a long exam\x02\r\nple of a split")).toBe(
    "this word is a long example of a split",
  );
});
