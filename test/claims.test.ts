import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaimTools, isOn, partsAbout } from "../server/claims.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { Gone, type Look, type Reader, Unreadable } from "../server/reader.ts";
import { Store } from "../server/store.ts";
import { type Claim, linkTo } from "../shared/claims.ts";

let store: Store;
let spaceId: string;
let judged: { text: string; model: string | null }[];
let says: object[] | string;
let opened: string[];
let shown: Claim[];

const PAGE = `Green tea has about 30 mg of caffeine in a cup. ${"Filler words go here. ".repeat(20)}`;
const look: Look = async (url) => {
  opened.push(url);
  if (url.includes("gone")) throw new Gone("There is no page at this address.");
  if (url.includes("down")) throw new Error("getaddrinfo ENOTFOUND");
  return url.includes("empty") ? "Turn on JavaScript" : url.includes("pdf") ? null : PAGE;
};
const reader: Reader = async (url) => {
  if (url.includes("empty")) throw new Unreadable("This page has almost no readable text.");
  return { kind: "pdf", text: PAGE, image: null };
};

const open = (model: string | null = "opus", signal = new AbortController().signal) =>
  new ClaimTools(
    {
      store,
      look,
      reader,
      judge: async (_rules, text, choice) => {
        judged.push({ text, model: choice.model });
        return typeof says === "string" ? says : `Here it is:\n${JSON.stringify(says)}`;
      },
    },
    { spaceId, main: { model, effort: "high" }, signal },
    () => {},
    (all) => {
      shown = all;
    },
  );
const claim = (text: string, source = "https://tea.example/caffeine") => ({ text, source });
const yes = { n: 1, found: "yes", words: "about 30 mg of caffeine", why: "" };

beforeEach(() => {
  store = new Store(mkdtempSync(join(tmpdir(), "co-bench-claims-")));
  spaceId = store.createSpace("Tea", "research").id;
  judged = [];
  says = [yes];
  opened = [];
  shown = [];
});

test("a claim counts only with words that are really on the page", async () => {
  says = [
    yes,
    { n: 2, found: "yes", words: "green tea cures colds", why: "" },
    { n: 3, found: "partly", words: "Green tea has “about 30 mg”", why: "It names no study." },
    { n: 4, found: "no", words: "", why: "Nothing about sleep." },
  ];
  const told = await open().check(["30 mg", "Cures", "Study", "Sleep"].map((t) => claim(t)));
  expect(shown.map((c) => [c.n, c.found, c.words])).toEqual([
    [1, "yes", "about 30 mg of caffeine"],
    [2, "no", ""],
    [3, "partly", "Green tea has “about 30 mg”"],
    [4, "no", ""],
  ]);
  expect(told).toContain("Do not write a claim that was not found");
  // One page is opened and sent once, however many claims rest on it.
  expect(opened).toHaveLength(1);
  expect(judged).toHaveLength(1);
});

test("a page that cannot be read says so, and does not stop the others", async () => {
  says = [{ ...yes, n: 4 }];
  await open().check([
    claim("A", "https://tea.example/gone"),
    claim("B", "https://tea.example/down"),
    claim("C", "https://tea.example/empty"),
    claim("D", "https://tea.example/pdf"),
  ]);
  expect(shown.map((c) => c.found)).toEqual(["unread", "unread", "unread", "yes"]);
  says = "I cannot do that.";
  const broken = open();
  await broken.check([claim("E")]);
  expect(shown).toMatchObject([{ found: "unread", why: "The check itself failed." }]);
  await expect(broken.check([claim("F", "no-such-id")])).rejects.toThrow("No source with id");
});

test("a better wording takes the place of the old claim", async () => {
  says = [{ n: 1, found: "no", words: "", why: "It says 30." }];
  const tools = open();
  await tools.check([claim("50 mg")]);
  says = [yes];
  await tools.check([{ ...claim("30 mg"), replaces: 1 }]);
  await tools.check([claim("30 mg")]);
  expect(shown.map((c) => [c.n, c.text, c.found])).toEqual([[1, "30 mg", "yes"]]);
  await expect(tools.check([{ ...claim("x"), replaces: 9 }])).rejects.toThrow("no claim 9");
  // What workers checked gets its own numbers.
  tools.add([
    { ...shown[0]!, n: 1, text: "Another" },
    { ...shown[0]!, n: 1, text: "Third" },
  ]);
  expect(shown.map((c) => c.n)).toEqual([1, 2, 3]);
});

test("a saved source is read from the library, and the plan that answers does the check", async () => {
  const { id } = store.saveSource(spaceId, {
    url: "https://tea.example/saved",
    title: "Tea",
    kind: "page",
    reason: "R",
    labels: [],
    folder: null,
    text: PAGE,
    image: null,
  });
  await open("gemini-4-neon").check([claim("30 mg", id)]);
  await open().check([claim("30 mg", "https://tea.example/saved?utm_source=x")]);
  expect(opened).toEqual([]);
  expect(shown).toMatchObject([{ page: "Tea", sourceId: id, url: "https://tea.example/saved" }]);
  expect(judged.map((j) => j.model)).toEqual(["gemini-4-neon", "sonnet"]);
});

test("stopping the answer stops the check", async () => {
  const stop = new AbortController();
  const tools = open("opus", stop.signal);
  says = "not json";
  stop.abort();
  await expect(tools.check([claim("A")])).rejects.toThrow();
});

test("a note keeps the claims whose links are in it, also after it is rewritten", async () => {
  const claims = open();
  says = [yes, { ...yes, n: 2 }];
  await claims.check([claim("30 mg"), claim("Other", "https://tea.example/other")]);
  const library = new LibraryTools(store, reader, spaceId, () => {});
  const note = { title: "Tea", reason: "R", labels: [], folder: null };
  library.saveNote({ ...note, text: "30 mg ([tea](https://tea.example/caffeine))." }, claims.all);
  const [saved] = store.sources(spaceId);
  expect(store.claims(saved!)).toMatchObject([{ n: 1, text: "30 mg" }]);
  library.saveNote({
    ...note,
    id: saved!.id,
    text: "About 30 mg, see https://tea.example/caffeine",
  });
  expect(store.claims(saved!)).toHaveLength(1);
  library.saveNote({ ...note, id: saved!.id, text: "Nothing left." });
  expect(store.claims(saved!)).toEqual([]);
});

test("copied words match in any spacing, marks and width, but not when something else is said", () => {
  const page = "The **middle** [finger](https://x.example) is\n the ｌｏｎｇｅｓｔ one.";
  expect(isOn(page, "the middle finger is the longest")).toBe(true);
  expect(isOn(page, "The middle … longest one")).toBe(true);
  expect(isOn(page, "the middle finger is the shortest")).toBe(false);
  expect(isOn(page, " … ")).toBe(false);
});

test("a long page sends the places that fit, found by the claim or by words in its own language", () => {
  const filler = "この文は関係がありません。\n\n".repeat(900);
  const page = `${filler}緑茶一杯のカフェインは約30ミリグラムです。\n\n${filler}`;
  const sent = partsAbout(page, [
    { text: "A cup of green tea has 30 mg of caffeine", near: "緑茶一杯のカフェイン" },
  ]);
  expect(sent).toContain("約30ミリグラム");
  expect(sent.length).toBeLessThan(6_000);
});

test("the link opens the page at the words", () => {
  const url = "https://tea.example/a";
  expect(linkTo({ url, words: "well-known **fact**" })).toBe(`${url}#:~:text=well%2Dknown%20fact`);
  expect(linkTo({ url, words: "" })).toBe(url);
  expect(linkTo({ url: null, words: "x" })).toBeNull();
});
