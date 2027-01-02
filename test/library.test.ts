import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Card, CardOf, KeptCard } from "../shared/cards.ts";
import { comingUp, editPlan, PlanEdit, tasksOf } from "../shared/plans.ts";
import { z } from "zod";
import { TeachingInput } from "../shared/teaching.ts";
import { purposeRules } from "../server/purpose-rules.ts";
import { READY_SUBJECTS, readyTeaching } from "../server/ready-teaching.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { type NewSource, Store } from "../server/store.ts";
import { readUpload } from "../server/uploads.ts";
import { startTurn } from "./start-turn.ts";

let dir: string;
let store: Store;
let space: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-test-"));
  store = new Store(dir);
  space = store.createSpace("Drawing", "learn").id;
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true });
});

const source = (over: Partial<NewSource>): NewSource => ({
  url: "https://example.com/a",
  title: "A page",
  kind: "page",
  reason: "Useful",
  labels: [],
  folder: null,
  text: "Some text",
  image: null,
  ...over,
});
const titles = (query: string) => store.search(space, query).map((h) => h.source.title);

/** Takes a library back to before one item could hold several versions. */
const UNVERSION = `DROP VIEW shelves; DROP INDEX versionsOf; ALTER TABLE sources DROP COLUMN versionOf; ALTER TABLE sources DROP COLUMN versionNote; ALTER TABLE sources DROP COLUMN madeOn; CREATE VIEW shelves AS SELECT spaceId, id AS sourceId, folder, savedAt AS addedAt FROM sources WHERE deletedAt IS NULL UNION ALL SELECT spaceId, sourceId, folder, addedAt FROM shared;`;

test("finds a source by words that are only inside it", () => {
  store.saveSource(space, source({ title: "Hands", text: "The thumb starts low on the palm." }));
  store.saveSource(
    space,
    source({ url: "https://example.com/b", title: "Eyes", text: "Thick upper lash." }),
  );
  expect(titles("where was that thing about the thumb?")).toEqual(["Hands"]);
});

test("finds Japanese words of any length, in a sentence without spaces", () => {
  store.saveSource(space, source({ title: "手", text: "漫画の手は、まず大きな箱を描きます。" }));
  store.saveSource(
    space,
    source({ url: "https://example.com/b", title: "Cooking", text: "寿司が好き" }),
  );
  for (const query of ["漫画", "箱", "漫画の描き方"]) expect(titles(query)).toEqual(["手"]);
});

test("full-width and half-width letters match each other", () => {
  store.saveSource(space, source({ title: "ＪＬＰＴ ｶﾀｶﾅ" }));
  expect(titles("jlpt")).toHaveLength(1);
  expect(titles("カタカナ")).toHaveLength(1);
});

test("a word in the title ranks above the same word in the text", () => {
  store.saveSource(space, source({ title: "Boxes" }));
  store.saveSource(
    space,
    source({ url: "https://example.com/b", title: "Heads", text: "Practise boxes first." }),
  );
  expect(titles("boxes")).toEqual(["Boxes", "Heads"]);
});

test("the same page is saved once, whatever tracking tags the link has", () => {
  const first = store.saveSource(space, source({ url: "https://youtu.be/dQw4w9WgXcQ?si=abc" }));
  const again = store.saveSource(
    space,
    source({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&utm_source=x", title: "Other" }),
  );
  expect(again).toEqual(first);
  expect(store.sources(space)).toHaveLength(1);
});

test("a source can be in two libraries without a copy, each with its own folder", () => {
  const other = store.createSpace("Cloud", "learn").id;
  const saved = store.saveSource(space, source({ title: "Palm", folder: "Hands" }));
  expect(store.sources(other)).toEqual([]);
  const [hit] = store.search(other, "palm");
  expect(hit!.source).toMatchObject({ id: saved.id, from: "Drawing", here: false, folder: null });

  store.share(other, hit!.source, "Bodies");
  store.share(other, hit!.source, "Again");
  expect(store.sources(other)).toMatchObject([{ id: saved.id, here: true, folder: "Bodies" }]);
  expect(store.sources(space)).toMatchObject([{ id: saved.id, from: null, folder: "Hands" }]);
  store.moveSources(other, [saved.id], "Shapes");
  expect(store.source(space, saved.id)!.folder).toBe("Hands");
  expect(store.source(other, saved.id)!.folder).toBe("Shapes");

  store.remove(other, saved.id);
  store.remove(space, saved.id);
  expect(store.sources(other)).toEqual([]);
  expect(store.sources(space)).toEqual([]);
});

test("a deleted source can come back, and is erased with its files after 30 days", () => {
  const page = source({ title: "Palm", folder: "Hands" });
  const saved = store.saveSource(space, page);
  store.remove(space, saved.id);
  expect(store.sources(space)).toEqual([]);
  expect(titles("palm")).toEqual([]);
  expect(store.source(space, saved.id)).toBeNull();
  expect(store.deleted(space).map((s) => s.id)).toEqual([saved.id]);
  expect(store.restore(space, saved.id)).toBe(true);
  expect(store.sources(space)).toMatchObject([{ id: saved.id, folder: "Hands" }]);

  store.remove(space, saved.id);
  const again = store.saveSource(space, page);
  expect(again.id).not.toBe(saved.id);
  expect(store.deleted(space)).toEqual([]);

  store.remove(space, again.id);
  const files = () => readdirSync(join(dir, "sources", space));
  const reopen = (days: number) => {
    store.close();
    setSystemTime(new Date(Date.now() + days * 86_400_000));
    store = new Store(dir);
    setSystemTime();
  };
  reopen(29);
  expect(files()).toEqual([`${again.id}.md`]);
  reopen(31);
  expect(store.deleted(space)).toEqual([]);
  expect(files()).toEqual([]);
});

test("deleting a source leaves it in the other spaces that have it", () => {
  const other = store.createSpace("Cloud", "learn").id;
  const saved = store.saveSource(space, source({ title: "Palm" }));
  store.share(other, saved, null);
  store.remove(space, saved.id);
  expect(store.sources(space)).toEqual([]);
  expect(store.sources(other)).toMatchObject([{ id: saved.id, from: "Drawing" }]);
  expect(store.text(store.source(other, saved.id)!)).toBe("Some text");
  expect(store.deleted(space)).toHaveLength(1);
  store.remove(other, saved.id);
  expect(store.putBack(other, saved.id)).toBe(true);
  expect(store.sources(other)).toHaveLength(1);
  expect(store.putBack(other, "unknown")).toBe(false);
  // Saving the same page again brings the old one back, since it was never gone.
  store.share(space, store.sourceByUrl(space, saved.url!)!, "Hands");
  expect(store.sources(space)).toMatchObject([{ id: saved.id, from: null, folder: "Hands" }]);
});

test("this library's matches come before other spaces', and the same page shows once", () => {
  const other = store.createSpace("Cloud", "learn").id;
  store.saveSource(other, source({ title: "Palm palm", url: "https://example.com/other" }));
  store.saveSource(other, source({ title: "Palm twin", url: "https://example.com/twin" }));
  store.saveSource(
    space,
    source({ title: "Trees", text: "a palm", url: "https://example.com/twin" }),
  );
  expect(store.search(space, "palm").map((h) => h.source.title)).toEqual(["Trees", "Palm palm"]);
});

test("the agent borrows from another space instead of downloading again", async () => {
  const other = store.createSpace("Cloud", "learn").id;
  const saved = store.saveSource(space, source({ title: "Palm" }));
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    other,
    () => {},
  );
  expect(tools.search("palm")).toContain('"savedIn":"Drawing","inThisLibrary":false');
  expect(tools.read(saved.id)).toBeTruthy();
  expect(() => tools.organize([{ ids: [saved.id], folder: "X" }])).toThrow("add_to_library");
  const about = { title: "Palm", reason: "R", labels: [], folder: "Bodies" };
  expect(await tools.save({ ...about, url: saved.url! })).toContain('"Drawing" had already');
  expect(store.sources(other)).toMatchObject([{ id: saved.id, folder: "Bodies" }]);
});

test("a card is kept once, found by its words, and replaced by a newer one", () => {
  const turn = startTurn(store, space, "path?", []);
  const map = (here: string): Card => ({
    kind: "map",
    title: "Path",
    parts: ["Lines", "Boxes"].map((name) => ({
      id: name,
      name,
      hint: "",
      about: `Practice ${name}`,
      here: name === here,
    })),
    links: [{ from: "Lines", to: "Boxes" }],
  });
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
    (card) => store.addCard(turn, card),
  );
  const cardId = (said: string) => said.split("Card id: ")[1]!;
  const about = { reason: "R", labels: [], folder: "Goal" };
  const first = cardId(tools.card(map("Lines")));
  tools.saveCard({ ...about, id: first });
  tools.saveCard({ ...about, id: first });
  const [kept] = store.search(space, "practice boxes").map((h) => h.source);
  expect(store.sources(space)).toMatchObject([{ id: kept!.id, kind: "map", cardId: first }]);
  expect(tools.read(kept!.id)).toContain("Lines → Boxes");

  tools.saveCard({ ...about, id: cardId(tools.card(map("Boxes"))), replaces: kept!.id });
  expect(store.sources(space)).toHaveLength(1);
  expect(store.keptCard(kept!)).toEqual(map("Boxes") as KeptCard);
  expect(() => tools.saveCard({ ...about, id: `${turn.id}:9` })).toThrow("No card");
});

test("a kept card is shown by the first picture in it", async () => {
  const turn = startTurn(store, space, "how?", []);
  const keep = (steps: CardOf<"steps">["steps"]) =>
    store.keepCard(space, store.addCard(turn, { kind: "steps", title: "Head", steps }), {
      reason: "R",
      labels: [],
      folder: null,
    })!;
  const drawing = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"/>';
  const bytes = new Uint8Array([1, 2, 3]);
  const cover = store.saveSource(space, { ...source({}), image: { bytes, type: "image/png" } });
  const plain = keep([{ title: "One", text: "Only words" }]);
  const drawn = keep([
    { title: "One", text: "Only words" },
    { title: "Two", text: "Drawn", drawing },
  ]);
  const borrowed = keep([{ title: "One", text: "From a lesson", sourceId: cover.id }]);
  expect([plain, drawn, borrowed].map((s) => s.hasImage)).toEqual([false, true, true]);
  expect(await store.image(plain)).toBeNull();
  const shown = (await store.image(drawn))!;
  expect([shown.type, new TextDecoder().decode(shown.bytes)]).toEqual(["image/svg+xml", drawing]);
  expect((await store.image(borrowed))!.type).toBe("image/png");
});

test("sources are linked once they were read, and a link the user removed stays off", () => {
  const save = (title: string) =>
    store.saveSource(space, source({ title, url: `https://example.com/${title}` }));
  const [why, how] = [save("why"), save("how")];
  const agent = () =>
    new LibraryTools(
      store,
      () => Promise.reject(new Error("no web")),
      space,
      () => {},
    );
  const link = {
    id: how.id,
    other: why.id,
    kind: "steps" as const,
    onThis: "Says why",
    onOther: "One line at a time",
  };
  const tools = agent();
  expect(() => tools.linkSources([link])).toThrow("You have not read");
  tools.read(how.id);
  tools.read(why.id);
  tools.linkSources([link]);
  const seen = (s: typeof why) =>
    store.links(space, s).map((l) => [l.side, l.source.title, l.reason]);
  expect(seen(why)).toEqual([["steps", "how", "One line at a time"]]);
  expect(seen(how)).toEqual([["why", "why", "Says why"]]);

  // Said again the other way around, it is still one link.
  tools.linkSources([{ ...link, id: why.id, other: how.id, kind: "first" }]);
  expect(seen(how)).toEqual([["before", "why", "One line at a time"]]);

  // What the user made and what they looked at each say so.
  tools.linkSources([{ ...link, kind: "reference" }]);
  expect(seen(how)).toEqual([["reference", "why", "Says why"]]);
  expect(seen(why)).toEqual([["work", "how", "One line at a time"]]);

  store.removeLink(space, how.id, why.id, true);
  expect(seen(how)).toEqual([]);
  expect(tools.linkSources([link])).toContain("The user removed these links before");
  expect(seen(how)).toEqual([]);
  tools.linkSources([link], true);
  expect(seen(how)).toHaveLength(1);

  // A deleted source takes its links off the page, and brings them back.
  store.remove(space, why.id);
  expect(seen(how)).toEqual([]);
  store.restore(space, why.id);
  expect(seen(how)).toHaveLength(1);
});

test("a kept card says what it was made from, and that source says where it is used", () => {
  const image = { bytes: new Uint8Array([1]), type: "image/png" };
  const lesson = store.saveSource(space, { ...source({ title: "Lesson" }), image });
  const turn = startTurn(store, space, "how?", []);
  const steps = [1, 2].map((n) => ({ title: `Line ${n}`, text: "Draw it", sourceId: lesson.id }));
  const id = store.addCard(turn, { kind: "steps", title: "Head", steps });
  const card = store.keepCard(space, id, { reason: "R", labels: [], folder: null })!;
  const reason = "Shown in step 1, Line 1; step 2, Line 2";
  expect(store.links(space, card)).toMatchObject([
    { side: "madeFrom", source: { id: lesson.id }, reason },
  ]);
  expect(store.links(space, lesson)).toMatchObject([
    { side: "usedIn", source: { id: card.id }, reason },
  ]);
});

test("the library survives a restart, and an unfinished answer is marked as stopped", () => {
  store.saveSource(space, source({}));
  startTurn(store, space, "Hello?");
  store.close();
  store = new Store(dir);
  expect(store.sources(space)).toHaveLength(1);
  expect(store.turns(space)[0].status).toBe("stopped");
  expect(readdirSync(join(dir, "sources", space))).toHaveLength(1);
});

test("a page that cannot be read is not saved", async () => {
  const tools = new LibraryTools(
    store,
    async () => Promise.reject(new Error("error 404")),
    space,
    () => {},
  );
  await expect(
    tools.save({
      url: "https://example.com/gone",
      title: "Gone",
      reason: "x",
      labels: [],
      folder: "X",
    }),
  ).rejects.toThrow("404");
  expect(store.sources(space)).toEqual([]);
});

test("the agent is told when only a link was saved", async () => {
  const tools = new LibraryTools(
    store,
    async () => ({ kind: "video", text: null, image: null }),
    space,
    () => {},
  );
  expect(
    await tools.save({
      url: "https://youtu.be/dQw4w9WgXcQ",
      title: "Video",
      reason: "x",
      labels: [],
      folder: "X",
    }),
  ).toContain("do not say what is inside");
  expect(tools.read(store.sources(space)[0].id)).toContain("Only the link");
});

test("the preview shows plain words around the match", () => {
  store.saveSource(
    space,
    source({
      text: "## Hands\n\nStart with **one box**, then see [fingers](https://example.com/f).",
    }),
  );
  expect(store.search(space, "fingers")[0].excerpt).toBe(
    "Hands Start with one box, then see fingers.",
  );
});

test("keeps notes without a link, finds them by their code, and changes only notes", () => {
  const tools = new LibraryTools(
    store,
    async () => {
      throw new Error("not used");
    },
    space,
    () => {},
  );
  const note = {
    reason: "Copy it later",
    labels: ["Docker"],
    folder: "Docker",
    text: "```\nFROM nginx\n```",
  };
  tools.saveNote({ title: "First", ...note });
  tools.saveNote({ title: "Second", ...note, text: "FROM redis" });
  expect(titles("nginx")).toEqual(["First"]);
  const id = store.sources(space).find((s) => s.title === "First")!.id;
  tools.saveNote({ id, title: "First, updated", ...note, text: "FROM caddy" });
  expect(titles("nginx")).toEqual([]);
  expect(titles("caddy")).toEqual(["First, updated"]);
  const page = store.saveSource(space, source({}));
  expect(() => tools.saveNote({ id: page.id, title: "X", ...note })).toThrow("Only notes");
});

test("folders ignore letter case, show what is loose, and refuse unknown ids", () => {
  const tools = new LibraryTools(
    store,
    async () => ({ kind: "page", text: "", image: null }),
    space,
    () => {},
  );
  const a = store.saveSource(space, source({ title: "Palm" }));
  const b = store.saveSource(space, source({ title: "Thumb", url: "https://example.com/b" }));
  expect(tools.outline()).toContain(`Not in a folder: "Palm", id ${a.id}`);
  tools.organize([{ ids: [a.id], folder: "Hands" }]);
  expect(tools.organize([{ ids: [b.id], folder: "hands" }])).toBe("- Hands: 2");
  expect(() => tools.organize([{ ids: [a.id, "nope"], folder: "Eyes" }])).toThrow("No source");
  expect(tools.outline()).toBe("- Hands: 2");
});

test("keeps attached files once, with a picture to look at and a document to search", async () => {
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  const turn = startTurn(store, space, "My goal", [
    await readUpload(new File([pixel], "goal.png")),
    await readUpload(new File(["Week 1: boxes"], "plan.txt")),
  ]);
  const [goal, plan] = turn.attachments;
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const about = { title: "T", reason: "R", labels: [], folder: "Goal" };
  await tools.saveFile({ ...about, id: goal!.id, text: "Portrait with short hair" });
  await tools.saveFile({ ...about, id: goal!.id, text: "Again" });
  await tools.saveFile({ ...about, id: plan!.id, text: "A plan" });
  expect(store.sources(space).map((s) => [s.kind, s.hasImage, s.attachmentId])).toEqual([
    ["file", false, plan!.id],
    ["image", true, goal!.id],
  ]);
  expect(store.search(space, "short hair")[0]?.source.kind).toBe("image");
  expect(store.search(space, "boxes")[0]?.source.kind).toBe("file");
  const picture = store.search(space, "short hair")[0]!.source.id;
  expect((await tools.picture(picture))?.type).toBe("image/webp");

  const other = store.createSpace("Japanese", "learn").id;
  const elsewhere = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    other,
    () => {},
  );
  expect(elsewhere.saveFile({ ...about, id: goal!.id, text: "x" })).rejects.toThrow("No attached");
});

test("the inbox holds each find once, until it is saved, dismissed or old", async () => {
  const tools = new LibraryTools(
    store,
    async () => ({ kind: "page", text: "Thumbs", image: null }),
    space,
    () => {},
  );
  const find = (name: string) => ({
    url: `https://example.com/${name}?utm_source=x`,
    title: name,
    reason: "R",
  });
  const waiting = () => store.inbox(space).map((f) => f.title);
  store.saveSource(space, source({ url: "https://example.com/have" }));
  const deleted = store.saveSource(space, source({ url: "https://example.com/deleted" }));
  store.remove(space, deleted.id);
  const all = ["have", "deleted", "a", "b", "c"].map(find);
  expect(tools.addToInbox(all)).toContain("3 added");
  expect(waiting()).toEqual(["c", "b", "a"]);
  expect(store.search(space, "thumbs")).toEqual([]);

  await tools.save({ ...find("a"), labels: [], folder: null });
  const b = store.inbox(space).find((f) => f.title === "b")!;
  store.dismissFinds(space, [b.id], true);
  expect(tools.addToInbox(all)).toContain("0 added");
  expect(waiting()).toEqual(["c"]);
  store.dismissFinds(space, [b.id], false);
  expect(waiting()).toEqual(["c", "b"]);

  store.close();
  setSystemTime(new Date(Date.now() + 31 * 86_400_000));
  store = new Store(dir);
  setSystemTime();
  expect(waiting()).toEqual([]);
});

test("the roadmap keeps what the user finished when the agent changes it", () => {
  const shown: string[] = [];
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
    ({ kind }) => String(shown.push(kind)),
  );
  const task = (title: string, id?: string) => ({ title, how: "H", minutes: 10, id });
  const plan = (...first: ReturnType<typeof task>[]) => ({
    goal: "Draw",
    learning: true,
    stages: [
      { name: "Lines", result: "R", tasks: first },
      { name: "Heads", result: "R", tasks: [task("Circle")] },
    ],
  });
  expect(tools.plansNow()).toBe("");
  tools.setPlan(plan(task("Line"), task("Box")), { withoutResearch: true });
  const [line, box] = store.plans(space)[0]!.stages[0]!.tasks;
  const { id } = store.plans(space)[0]!;
  tools.changePlan({ id, change: [{ id: line!.id, done: true }] });
  expect(tools.plansNow()).toContain("Lines 1/2, Heads 0/1");
  expect(tools.plansNow()).toContain(`[to do] Box, id ${box!.id}`);

  expect(() => tools.setPlan(plan(task("Curve")))).toThrow(`with id ${id}`);
  expect(() => tools.setPlan(plan(task("Curve")), { id })).toThrow(`"Line", id ${line!.id}`);
  tools.setPlan(plan(task("Straight line", line!.id), task("Copy", line!.id)), { id });
  expect(store.plans(space)[0]!.stages[0]!.tasks).toMatchObject([
    { id: line!.id, title: "Straight line", done: true },
    { title: "Copy", done: false },
  ]);
  tools.changePlan({
    id,
    change: tasksOf(store.plans(space)[0]!).map((t) => ({ id: t.id, done: true })),
  });
  expect(tools.plansNow()).toContain("Everything is done");
  tools.setPlan(plan(task("New")), { id, startOver: true, withoutResearch: true });
  expect(tools.plansNow()).toContain("Lines 0/1");
  expect(() => tools.changePlan({ id, change: [{ id: "nope", done: true }] })).toThrow("gone");
  expect(shown).toEqual(["roadmap"]);
  expect(store.plans(store.createSpace("Cloud", "learn").id)).toEqual([]);
});

test("a task keeps the days it was worked on, on the user's clock", () => {
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  store.setZone("Asia/Jakarta");
  const { id } = store.addPlan(space, {
    goal: "Draw",
    learning: false,
    stages: [{ id: "s", name: "", tasks: [{ id: "t", title: "Hands", done: false }] }],
  });
  const task = () => tasksOf(store.plan(space, id)!)[0];
  const on = (moment: string, work: () => void) => {
    setSystemTime(new Date(moment));
    work();
  };
  // Just after midnight in Jakarta, and still the day before in UTC.
  on("2026-12-31T17:30:00Z", () =>
    tools.changePlan({ id, change: [{ id: "t", update: { note: "Ten hands" } }] }),
  );
  on("2027-01-02T05:00:00Z", () => tools.changePlan({ id, change: [{ id: "t", update: {} }] }));
  expect(tools.plansNow()).toContain("worked on from 2027-01-01 to 2027-01-02");
  on("2027-01-03T05:00:00Z", () => tools.changePlan({ id, change: [{ id: "t", done: true }] }));
  expect(JSON.parse(tools.readPlan(id)).stages[0].tasks[0].workedOn).toEqual({
    from: "2027-01-01",
    to: "2027-01-03",
  });
  // The user corrects the days.
  const [first] = task()!.updates!;
  const fix = (change: object) =>
    tools.changePlan({ id, change: [{ id: "t", ...change }] } as never);
  fix({ update: { id: first!.id, day: "2026-12-30" }, doneDay: "2027-01-02" });
  expect(task()).toMatchObject({ done: true, doneAt: "2027-01-02" });
  expect(task()!.updates).toContainEqual(
    expect.objectContaining({ id: first!.id, day: "2026-12-30", note: "Ten hands" }),
  );
  expect(() => fix({ update: { day: "2027-01-04" } })).toThrow("still to come");
  expect(() => fix({ update: { id: "nope" } })).toThrow("no update");
  // A new version of the plan does not lose them.
  const plan = (item: object) => ({
    goal: "Draw",
    learning: false,
    stages: [{ name: "", tasks: [item as { title: string }] }],
  });
  expect(() => tools.setPlan(plan({ title: "Feet" }), { id })).toThrow('"Hands", id t');
  tools.setPlan(plan({ title: "Both hands", id: "t" }), { id });
  expect(task()!.updates).toHaveLength(2);
  fix({ removeUpdates: task()!.updates!.map((u) => u.id) });
  expect(task()!.updates).toBeUndefined();
  setSystemTime();
});

test("an update can be taken back, also with the task or the part around it", () => {
  const update = { id: "u", day: "2027-01-01", note: "Ten hands" };
  const plan = {
    goal: "G",
    learning: false,
    stages: [
      { id: "a", name: "A", tasks: [{ id: "1", title: "One", done: false, updates: [update] }] },
      { id: "b", name: "B", tasks: [] },
    ],
  };
  for (const edit of [
    { do: "set update", id: "1", update: { ...update, day: "2027-01-02" } },
    { do: "set update", id: "1", update: { ...update, id: "v" } },
    { do: "remove update", id: "1", update: "u" },
    { do: "set task", id: "1", task: { done: true } },
    { do: "remove task", id: "1" },
    { do: "remove stage", id: "a" },
  ] satisfies PlanEdit[]) {
    const { after, undo } = editPlan(plan, [edit]);
    expect(after).not.toEqual(plan);
    // As it comes back from the page.
    expect(editPlan(after, PlanEdit.array().parse(undo)).after).toEqual(plan);
  }
});

test("labels ignore letter case, and the agent sees and fixes them", () => {
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const a = store.saveSource(space, source({ labels: ["Beginner"] }));
  const b = store.saveSource(
    space,
    source({ url: "https://example.com/b", labels: ["beginner", "BEGINNER", "Video"] }),
  );
  expect(b.labels).toEqual(["Beginner", "Video"]);
  expect(tools.outline()).toContain("- Labels: Beginner 2, Video 1");
  tools.setLabels([{ ids: [a.id, b.id], labels: ["video"] }]);
  expect(store.sources(space).map((s) => s.labels)).toEqual([["Video"], ["Video"]]);
  expect(() => tools.setLabels([{ ids: ["x"], labels: [] }])).toThrow("No source");
});

test("the agent leaves the user's own labels alone, until the user asks for a change", () => {
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const { id } = store.saveSource(space, source({ labels: ["Beginner"] }));
  const now = () => store.source(space, id)!;
  store.editLabel(space, [now().id], "Practice", true);
  store.editLabel(space, [now().id], "beginner", false);
  expect(now().labels).toEqual(["Practice"]);
  // Tapping twice changes nothing.
  store.editLabel(space, [now().id], "practice", true);
  expect(now().labels).toEqual(["Practice"]);

  expect(tools.setLabels([{ ids: [id], labels: ["Beginner", "Video"] }])).toContain("userAsked");
  expect(now().labels).toEqual(["Practice", "Video"]);
  // Nothing of the user's was in the way.
  store.editLabel(space, [now().id], "Beginner", true);
  expect(tools.setLabels([{ ids: [id], labels: ["Practice", "Beginner"] }])).not.toContain(
    "userAsked",
  );

  tools.setLabels([{ ids: [id], labels: ["Drills"] }], true);
  expect(now().labels).toEqual(["Drills"]);
  // What the user asked for is theirs now, too.
  tools.setLabels([{ ids: [id], labels: ["Practice", "Video"] }]);
  expect(now().labels).toEqual(["Drills", "Video"]);
});

test("one label goes on many sources at once, and only on those in this library", () => {
  const ids = ["a", "b"].map(
    (u) =>
      store.saveSource(space, source({ url: `https://example.com/${u}`, labels: ["Video"] })).id,
  );
  const other = store.createSpace("Other", "learn").id;
  const theirs = store.saveSource(other, source({ url: "https://example.com/c" })).id;
  const before = store.source(other, theirs)!.labels;
  expect(store.editLabel(space, [...ids, theirs, "gone"], "Hands", true)).toBe(2);
  expect(store.sources(space).map((s) => s.labels)).toEqual([
    ["Video", "Hands"],
    ["Video", "Hands"],
  ]);
  expect(store.source(other, theirs)!.labels).toEqual(before);
  store.editLabel(space, ids, "video", false);
  expect(store.sources(space).map((s) => s.labels)).toEqual([["Hands"], ["Hands"]]);
});

test("a renamed picture keeps its file, labels and folder, and is found by its new name", async () => {
  const steps: string[] = [];
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    (step) => steps.push(step.detail),
  );
  const image = { bytes: new Uint8Array([1, 2, 3]), type: "image/webp" };
  const before = store.saveSource(
    space,
    source({
      url: null,
      kind: "image",
      title: "IMG_2031",
      labels: ["Mine"],
      folder: "Hands",
      image,
    }),
  );
  const other = store.createSpace("Anatomy", "learn").id;
  store.share(other, before, null);
  tools.rename([{ id: before.id, title: "My work: praying hands" }]);
  const after = store.source(space, before.id)!;
  expect(after).toEqual({ ...before, title: "My work: praying hands" });
  expect((await store.image(after))?.bytes).toEqual(image.bytes);
  expect(store.search(space, "praying").map((h) => h.source.id)).toEqual([before.id]);
  expect(store.source(other, before.id)?.title).toBe("My work: praying hands");
  expect(tools.shown.get(before.id)?.title).toBe("My work: praying hands");
  expect(steps).toEqual(["My work: praying hands"]);
  // One wrong id changes nothing at all.
  expect(() =>
    tools.rename([
      { id: before.id, title: "Half" },
      { id: "x", title: "Done" },
    ]),
  ).toThrow("No source");
  expect(store.source(space, before.id)?.title).toBe("My work: praying hands");
});

test("a deleted space comes back whole, and another space keeps what it uses", () => {
  const other = store.createSpace("Cloud", "learn").id;
  const kept = store.saveSource(space, source({ title: "Kept" }));
  store.saveSource(space, source({ url: "https://example.com/b", title: "Left" }));
  store.share(other, kept, null);
  store.saveFact(space, { topic: "Goal", text: "Hands", everywhere: false });
  startTurn(store, space, "Hands?");
  store.deleteSpace(space);
  expect(store.spaces().map((s) => s.name)).toEqual(["Cloud"]);
  expect(store.deletedSpaces()).toEqual([{ id: space, name: "Drawing", purpose: "learn" }]);
  expect(store.source(other, kept.id)?.from).toBe("Drawing");
  expect(store.search(other, "left")).toEqual([]);

  const fresh = store.createSpace("drawing", "learn");
  expect(fresh.id).not.toBe(space);
  expect(store.view(fresh)).toMatchObject({ sources: [], turns: [], facts: [] });
  store.restoreSpace({ id: space, name: "Drawing" });
  expect(store.spaces().map((s) => s.name)).toEqual(["Drawing 2", "Cloud", "drawing"]);
  const back = store.view(store.space(space)!);
  expect([back.sources.length, back.turns.length, back.facts.length]).toEqual([2, 1, 1]);
});

test("after 30 days a deleted space is gone, except for what another space uses", async () => {
  const other = store.createSpace("Cloud", "learn").id;
  const file = await readUpload(new File(["My goal"], "goal.txt"));
  const turn = startTurn(store, space, "Hands?", [file, file]);
  const [used, unused] = turn.attachments;
  const attached = store.saveSource(
    space,
    source({ url: null, title: "Goal", attachmentId: used!.id }),
  );
  store.saveSource(space, source({ title: "Left" }));
  store.saveFact(space, { topic: "Goal", text: "Hands", everywhere: false });
  store.share(other, attached, null);
  store.deleteSpace(space);
  store.close();
  setSystemTime(new Date(Date.now() + 31 * 86_400_000));
  store = new Store(dir);
  expect(store.deletedSpaces()).toEqual([]);
  setSystemTime();
  expect(store.sources(other).map((s) => s.title)).toEqual(["Goal"]);
  expect(store.sources(space)).toEqual([]);
  expect(store.facts(space)).toEqual([]);
  expect(store.attachment(space, used!.id)).not.toBeNull();
  expect(store.attachment(space, unused!.id)).toBeNull();
  // Once nothing uses it any more, the rest goes too.
  store.remove(other, attached.id);
  store.close();
  setSystemTime(new Date(Date.now() + 62 * 86_400_000));
  store = new Store(dir);
  setSystemTime();
  expect(store.space(space)).toBeNull();
});

test("a new roadmap needs sources that were read, and stays a draft until the user takes it", async () => {
  const page = (text: string | null) =>
    Promise.resolve({ kind: "page" as const, text, image: null });
  const tools = new LibraryTools(
    store,
    (url) => page(url.includes("empty") ? null : "First lines, then boxes."),
    space,
    () => {},
    () => "card",
  );
  const save = async (name: string) => {
    const url = `https://example.com/${name}`;
    const said = await tools.save({ url, title: name, reason: "R", labels: [], folder: "Goal" });
    return said.match(/with id ([\w-]+)/)![1]!;
  };
  const plan = (goal: string, ...sourceIds: string[]) => ({
    goal,
    learning: true,
    stages: ["Lines", "Heads"].map((name) => ({
      name,
      result: "R",
      sourceIds,
      tasks: [{ title: "T", how: "H", minutes: 10 }],
    })),
  });
  const [a, b, empty] = [await save("course-a"), await save("course-b"), await save("empty")];
  expect(() => tools.setPlan(plan("From memory"))).toThrow("needs research first");
  expect(() => tools.setPlan(plan("One teacher", a))).toThrow("needs research first");
  expect(() => tools.setPlan(plan("Not read", a, empty))).toThrow("could not read");
  expect(store.plans(space)[0] ?? null).toBeNull();

  tools.setPlan(plan("First", a, b));
  expect(tools.plansNow()).toContain("has not accepted");
  // There is nothing to go back to.
  expect(store.settlePlan(space, store.plans(space)[0]!.id, "old")).toBe(false);
  expect(store.settlePlan(space, store.plans(space)[0]!.id, "new")).toBe(true);
  expect(tools.plansNow()).not.toContain("draft");
  store.tickTasks(space, [tasksOf(store.plans(space)[0]!)[0]!.id], true);

  // Two tries at a new one still leave the accepted one, with its ticks, to go back to.
  tools.setPlan(plan("Second", a, b), { id: store.plans(space)[0]!.id, startOver: true });
  tools.setPlan(plan("Third", a, b), { id: store.plans(space)[0]!.id, startOver: true });
  expect(store.plans(space)[0]!.goal).toBe("Third");
  expect(store.settlePlan(space, store.plans(space)[0]!.id, "old")).toBe(true);
  expect(store.plans(space)[0]!.goal).toBe("First");
  expect(tasksOf(store.plans(space)[0]!)[0]!.done).toBe(true);
  expect(store.settlePlan(space, store.plans(space)[0]!.id, "new")).toBe(false);
});

test("a space keeps its purpose through deleting, and the agent can change it", () => {
  const { id } = store.createSpace("Coffee", "research");
  store.deleteSpace(id);
  store.restoreSpace({ id, name: "Coffee" });
  expect(store.createSpace("coffee", "learn")).toEqual({ id, name: "Coffee", purpose: "research" });
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  tools.setPurpose("build");
  expect(store.space(space)?.purpose).toBe("build");
  expect(store.space(id)?.purpose).toBe("research");
});

test("a task that stays open for a week is asked about once", () => {
  const home = mkdtempSync(join(tmpdir(), "co-bench-stuck-"));
  const own = new Store(home);
  const { id } = own.createSpace("Drawing", "learn");
  const tools = new LibraryTools(
    own,
    () => Promise.reject(new Error("no web")),
    id,
    () => {},
  );
  const db = new Database(join(home, "library.db"));
  const wait = (days: number) =>
    db.run("UPDATE plans SET movedAt = ?", [
      new Date(Date.now() - days * 86_400_000).toISOString(),
    ]);
  const task = (title: string, known?: string) => ({ title, how: "H", minutes: 10, id: known });
  const plan = (...tasks: ReturnType<typeof task>[]) => ({
    goal: "Draw",
    learning: true,
    stages: [
      { name: "Lines", result: "R", tasks },
      { name: "Heads", result: "R", tasks: [task("Circle")] },
    ],
  });
  expect(own.stuck(id)).toBeNull();
  tools.setPlan(plan(task("Line"), task("Box")), { withoutResearch: true });
  wait(9);
  // A draft is not a plan the user follows yet.
  expect(own.stuck(id)).toBeNull();
  own.settlePlan(id, own.plans(id)[0]!.id, "new");
  const [line, box] = own.plans(id)[0]!.stages[0]!.tasks;
  wait(6.9);
  expect(own.stuck(id)).toBeNull();
  wait(8.5);
  expect(own.stuck(id)).toMatchObject({ task: { title: "Line" }, days: 8 });
  // An id that does not exist is no progress. A tick on any task is.
  own.tickTasks(id, ["nope"], true);
  expect(own.stuck(id)).not.toBeNull();
  own.tickTasks(id, [box!.id], true);
  expect(own.stuck(id)).toBeNull();
  wait(8);
  expect(own.stopAsking(id, "nope")).toBe(false);
  expect(own.stopAsking(id, line!.id)).toBe(true);
  wait(30);
  expect(own.stuck(id)).toBeNull();
  // The agent changing the roadmap does not bring the question back.
  tools.setPlan(plan(task("Short line", line!.id), task("Box", box!.id)), {
    id: own.plans(id)[0]!.id,
  });
  wait(30);
  expect(own.stuck(id)).toBeNull();
  own.tickTasks(id, [line!.id], true);
  wait(7);
  expect(own.stuck(id)).toMatchObject({ task: { title: "Circle" }, days: 7 });
  own.tickTasks(id, [own.stuck(id)!.task.id], true);
  wait(30);
  expect(own.stuck(id)).toBeNull();
  db.close();
  own.close();
  rmSync(home, { recursive: true, force: true });
});

test("a review stays on its task, says both sides, and leaves the tick to the user", async () => {
  const work: { kind: "image"; name: string; bytes: Uint8Array; width: number; height: number } = {
    kind: "image",
    name: "boxes.webp",
    bytes: new Uint8Array([1, 2, 3]),
    width: 1,
    height: 1,
  };
  const turn = startTurn(store, space, "Review my work: Box", [work]);
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
    (card) => store.addCard(turn, card),
  );
  const task = (title: string, id?: string) => ({ title, how: "H", minutes: 10, id });
  const plan = (...tasks: ReturnType<typeof task>[]) => ({
    goal: "Draw",
    learning: true,
    stages: [
      { name: "Lines", result: "R", tasks },
      { name: "Heads", result: "R", tasks: [task("Circle")] },
    ],
  });
  tools.setPlan(plan(task("Box")), { withoutResearch: true });
  store.settlePlan(space, store.plans(space)[0]!.id, "new");
  const { id } = tasksOf(store.plans(space)[0]!)[0]!;
  const point = { what: "The far edges spread apart.", where: "Top left box" };
  const base = { taskId: id, title: "Box", next: "Draw 5 boxes." };
  expect((await tools.lastWork(id)).text).toContain("not reviewed before");

  // One side alone is only allowed at the ends.
  const partly = { ...base, result: "partly there" } as const;
  expect(() => tools.review({ ...partly, good: [point], missing: [] })).toThrow("missing");
  expect(() => tools.review({ ...partly, good: [], missing: [point] })).toThrow("good");
  expect(() =>
    tools.review({ ...base, result: "good enough", good: [], missing: [point] }),
  ).toThrow("not yet");
  expect(() =>
    tools.review({ ...base, taskId: "nope", result: "not yet", good: [], missing: [point] }),
  ).toThrow("read_plan");
  expect(store.turns(space)[0]!.cards.filter((c) => c.kind === "review")).toEqual([]);

  tools.review({ ...base, result: "not yet", good: [], missing: [point] });
  expect(tools.plansNow()).toContain(`[to do] Box, id ${id}, last review: not yet`);
  // Work that was reviewed counts as working on it.
  expect(tools.plansNow()).toContain(`worked on from ${store.today()} to ${store.today()}`);
  const last = await tools.lastWork(id);
  expect(last.text).toContain("The far edges spread apart.");
  expect(last.pictures).toEqual([work.bytes]);

  tools.review({ ...base, result: "good enough", good: [point], missing: [] });
  expect(tasksOf(store.plans(space)[0]!)[0]!.done).toBe(false);
  tools.setPlan(plan(task("Bigger box", id)), { id: store.plans(space)[0]!.id });
  expect(store.lastReview(space, id)?.review.result).toBe("good enough");
  // Work outside the roadmap can be reviewed too, and a review is not kept as a card.
  tools.review({ title: "A poem", next: "N", result: "not yet", good: [], missing: [point] });
  const at = store.turns(space)[0]!.cards.length - 1;
  expect(() =>
    tools.saveCard({ id: `${turn.id}:${at}`, reason: "R", labels: [], folder: null }),
  ).toThrow("can be kept");
});

test("a space made before purposes existed is for learning", () => {
  const old = mkdtempSync(join(tmpdir(), "co-bench-old-"));
  new Store(old).close();
  const db = new Database(join(old, "library.db"));
  db.exec(
    `ALTER TABLE spaces DROP COLUMN purpose; DROP TABLE teaching; DROP TABLE library; DROP TABLE signIns; ALTER TABLE sources DROP COLUMN pictures; ALTER TABLE turns DROP COLUMN skill; ALTER TABLE turns DROP COLUMN choice; ALTER TABLE spaces DROP COLUMN queuePause; DROP TABLE plans; CREATE TABLE roadmaps (spaceId TEXT PRIMARY KEY, roadmap TEXT NOT NULL); ALTER TABLE sources DROP COLUMN original; ALTER TABLE sources DROP COLUMN pages; ALTER TABLE sources DROP COLUMN fileHash; DROP TABLE workers; ALTER TABLE turns DROP COLUMN workers; ALTER TABLE turns DROP COLUMN planLimit; ALTER TABLE sources DROP COLUMN labelEdits; ALTER TABLE spaces DROP COLUMN told; ALTER TABLE turns DROP COLUMN about; DROP TABLE vacancies; DROP TABLE schedules; ALTER TABLE attachments DROP COLUMN mime; ALTER TABLE spaces DROP COLUMN read; ALTER TABLE turns DROP COLUMN repeat; ALTER TABLE spaces DROP COLUMN seenAt; ALTER TABLE spaces DROP COLUMN rules; DROP TABLE practice; ALTER TABLE sources DROP COLUMN claims; DROP TABLE tableChanges; DROP TABLE tables; DROP TABLE links; ALTER TABLE sources DROP COLUMN waiting; ${UNVERSION} PRAGMA user_version = 10;`,
  );
  db.exec("INSERT INTO spaces (id, name) VALUES ('a', 'Drawing')");
  db.close();
  const now = new Store(old);
  expect(now.spaces()).toEqual([{ id: "a", name: "Drawing", purpose: "learn" }]);
  now.close();
  rmSync(old, { recursive: true, force: true });
});

test("Gemini answers from before its reused tokens were counted right are put right once", () => {
  const usage = (model: string) => ({
    model,
    effort: "medium" as const,
    tokens: { read: 24_000, cached: 34_000, written: 900 },
  });
  for (const model of ["gemini-4-helium", "claude-sonnet-5-6"]) {
    const turn = startTurn(store, space, model);
    store.finishTurn({
      ...turn,
      status: "done",
      answer: "A",
      usage: usage(model),
    });
  }
  store.close();
  const db = new Database(join(dir, "library.db"));
  db.exec(
    `DROP TABLE vacancies; DROP TABLE schedules; ALTER TABLE workers DROP COLUMN schedule; ALTER TABLE library DROP COLUMN zone; ALTER TABLE attachments DROP COLUMN mime; ALTER TABLE spaces DROP COLUMN read; ALTER TABLE turns DROP COLUMN repeat; ALTER TABLE spaces DROP COLUMN seenAt; ALTER TABLE spaces DROP COLUMN rules; DROP TABLE practice; ALTER TABLE workers DROP COLUMN team; ALTER TABLE workers DROP COLUMN claims; ALTER TABLE sources DROP COLUMN claims; DROP TABLE tableChanges; DROP TABLE tables; DROP TABLE links; ALTER TABLE sources DROP COLUMN waiting; ${UNVERSION} DROP TABLE plans; CREATE TABLE roadmaps (spaceId TEXT PRIMARY KEY, roadmap TEXT NOT NULL, movedAt TEXT NOT NULL); PRAGMA user_version = 23`,
  );
  db.close();
  const read = () => store.turns(space).map((t) => t.usage!.tokens!.read);
  store = new Store(dir);
  expect(read()).toEqual([58_000, 24_000]);
  store.close();
  store = new Store(dir);
  expect(read()).toEqual([58_000, 24_000]);
});

test("a subject is taught by ready rules or by researched ones, never by made up ones", () => {
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  expect(tools.teaching()).toBeNull();
  tools.useReadyTeaching("drawing");
  expect(tools.teaching()).toMatchObject({ subject: "Drawing", ready: true });

  const read = store.saveSource(space, source({ title: "A guitar course", text: "Chords first." }));
  const also = store.saveSource(
    space,
    source({ url: "https://example.com/b", title: "A study", text: "Slow practice." }),
  );
  const link = store.saveSource(
    space,
    source({ url: "https://example.com/c", title: "Closed page", text: null }),
  );
  const plan = (...ids: (string | undefined)[]) => ({
    subject: "Guitar",
    rules: ids.map((sourceId, i) => ({ name: `Rule ${i}`, text: "Do this.", sourceId })),
  });
  expect(() => tools.saveTeaching(plan(read.id, read.id, undefined))).toThrow("need research");
  expect(() => tools.saveTeaching(plan(read.id, link.id))).toThrow("could not read");
  expect(tools.teaching()?.subject).toBe("Drawing");

  tools.saveTeaching(plan(read.id, also.id, undefined));
  // The rules keep saying where they came from after the source is gone.
  tools.delete([read.id]);
  expect(tools.teaching()?.rules.map((r) => r.source?.title)).toEqual([
    "A guitar course",
    "A study",
    undefined,
  ]);
  expect(store.teaching(store.createSpace("Cloud", "learn").id)).toBeNull();
});

test("only a space for learning gets rules for teaching", () => {
  const drawing = readyTeaching("drawing");
  const learn = purposeRules("learn", drawing);
  expect(learn).toContain("How to teach Drawing");
  for (const { text } of drawing.rules) expect(learn).toContain(text);
  expect(purposeRules("learn", null)).toContain("use_ready_teaching");
  expect(purposeRules("research", drawing)).not.toContain("How to teach");
});

test("every ready rule fits the limits the agent has, and shows its source", () => {
  for (const { subject, rules } of READY_SUBJECTS.map(readyTeaching)) {
    const parsed = z.object(TeachingInput).safeParse({ subject, rules });
    expect(parsed.error?.issues ?? []).toEqual([]);
    for (const r of rules) if (r.source) expect(URL.canParse(r.source.url ?? "")).toBe(true);
  }
});

test("a search gives the paragraphs that match, and where to read on", () => {
  const filler = "Sharpen the pencil and sit straight before you start. ".repeat(20);
  const long = `${filler}\n\nThe thumb starts low, at the wrist.\n\n${filler}`;
  const { id } = store.saveSource(space, source({ title: "Hands", text: long }));
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const [hit] = JSON.parse(tools.search("thumb")) as {
    passages: { text: string; start: number }[];
  }[];
  expect(hit!.passages).toHaveLength(1);
  expect(hit!.passages[0]!.text).toContain("The thumb starts low, at the wrist.");
  expect(hit!.passages[0]!.text.length).toBeLessThanOrEqual(600);
  expect(tools.read(id, { start: hit!.passages[0]!.start }).slice(0, 700)).toContain(
    "The thumb starts low",
  );
});

test("the library list comes in pages, and one folder at a time", () => {
  for (let i = 0; i < 45; i++)
    store.saveSource(
      space,
      source({
        title: `S${i}`,
        url: `https://example.com/${i}`,
        folder: i < 3 ? "Hands" : "Heads",
      }),
    );
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const first = JSON.parse(tools.list());
  expect(first.sources[0].saved).toBe(store.today());
  expect([first.total, first.sources.length, first.more]).toEqual([
    45,
    40,
    "Continue with start=40.",
  ]);
  const rest = JSON.parse(tools.list(undefined, 40));
  expect([rest.sources.length, rest.more]).toEqual([5, undefined]);
  expect(JSON.parse(tools.list("hands")).total).toBe(3);
});

test("pictures inside a page can be shown, looked at, and go when the page goes", async () => {
  const picture = (n: number) => ({
    caption: `Step ${n}`,
    width: 9,
    height: 9,
    type: "image/webp",
    bytes: Uint8Array.of(n),
  });
  const { id } = store.saveSource(
    space,
    source({ title: "Hands", pictures: [picture(1), picture(2)] }),
  );
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  expect((await tools.picture(id, 2))!.bytes[0]).toBe(2);
  await expect(tools.picture(id, 3)).rejects.toThrow("2 pictures");
  const steps = (number: number) => () =>
    tools.card({
      kind: "steps",
      title: "Hands",
      steps: [1, 2].map(() => ({ title: "A", text: "B", sourceId: id, picture: number })),
    });
  expect(steps(2)()).toContain("The user will see this");
  expect(steps(3)).toThrow("picture:3");
});

test("a folder can hold folders, one level deep, typed with or without spaces", () => {
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const save = (title: string, folder: string) =>
    store.saveSource(space, source({ title, folder, url: `https://example.com/${title}` })).folder;
  expect(save("a", "Hands")).toBe("Hands");
  expect(save("b", "hands / Poses")).toBe("Hands / Poses");
  expect(save("c", "HANDS /  poses ")).toBe("Hands / Poses");
  expect(save("d", "Hands / Poses / Fists")).toBe("Hands / Poses/Fists");
  expect(save("e", "eyes/lashes")).toBe("eyes / lashes");
  expect(save("f", "Noses / ")).toBe("Noses");
  expect(save("g", " / ")).toBe(null as never);
  expect(save("h", "Feet / Toes")).toBe("Feet / Toes");
  // The folder around it is known, even when nothing is directly in it.
  expect(save("i", "feet")).toBe("Feet");
  const outline = tools.outline();
  expect(outline).toContain(
    "- Hands: 4, 1 of them not in an inner folder\n  - Hands / Poses/Fists: 1\n  - Hands / Poses: 2",
  );
  expect(JSON.parse(tools.list("hands")).total).toBe(4);
  expect(JSON.parse(tools.list("Hands/poses")).total).toBe(2);
  // An old folder with a slash in its name is still found, reused and moved as one.
  const database = new Database(join(dir, "library.db"));
  database.run("UPDATE sources SET folder = 'UI/UX' WHERE title = 'a'");
  database.close();
  expect(save("j", "ui/ux")).toBe("UI/UX");
  expect(JSON.parse(tools.list("UI/UX")).total).toBe(2);
  tools.moveFolders([{ from: "ui/ux", to: "Design" }]);
  expect(JSON.parse(tools.list("Design")).total).toBe(2);
});

test("the overview counts each space's library, and its search looks through all of them", () => {
  const other = store.createSpace("Anatomy", "research").id;
  const saved = store.saveSource(space, source({ title: "Palm", folder: "Hands / Poses" }));
  store.saveSource(space, source({ title: "Eye", folder: "Heads", url: "https://example.com/2" }));
  store.saveSource(
    space,
    source({ title: "Thumb", folder: "Hands", url: "https://example.com/3" }),
  );
  store.share(other, saved, null);
  startTurn(store, other, "What is a palm?");
  expect(store.overview()).toMatchObject([
    { space: { name: "Anatomy" }, sources: 1, folders: [], answering: true, workers: 0 },
    {
      space: { name: "Drawing" },
      sources: 3,
      folders: [
        { name: "Hands", sources: 2 },
        { name: "Heads", sources: 1 },
      ],
      usedAt: null,
      answering: false,
    },
  ]);
  // A folder's name finds what is in it.
  expect(store.search(space, "heads").map((h) => h.source.title)).toEqual(["Eye"]);
  // A shared source is found once, with the space that saved it.
  expect(store.search(null, "palm").map((h) => [h.source.title, h.source.from])).toEqual([
    ["Palm", "Drawing"],
  ]);
  store.deleteSpace(space);
  expect(store.overview().map((s) => s.space.name)).toEqual(["Anatomy"]);
});

test("whole folders move at once, and refuse a name that is not there", () => {
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const folders = () =>
    store
      .sources(space)
      .map((s) => `${s.title}: ${s.folder}`)
      .toSorted();
  for (const [title, folder] of [
    ["a", "Hands"],
    ["b", "Hands / Poses"],
    ["c", "Eyes"],
  ] as const)
    store.saveSource(space, source({ title, folder, url: `https://example.com/${title}` }));
  tools.moveFolders([{ from: "eyes", to: "Lessons / Eyes" }]);
  tools.moveFolders([{ from: "HANDS", to: "Bodies" }]);
  expect(folders()).toEqual(["a: Bodies", "b: Bodies / Poses", "c: Lessons / Eyes"]);
  tools.moveFolders([{ from: "Bodies", to: "Lessons / Hands" }]);
  expect(folders()).toEqual(["a: Lessons / Hands", "b: Lessons / Hands", "c: Lessons / Eyes"]);
  tools.moveFolders([{ from: "Lessons / Eyes", to: "Faces" }]);
  expect(folders()[2]).toBe("c: Faces");
  expect(() => tools.moveFolders([{ from: "Feet", to: "Lessons / Feet" }])).toThrow("no folder");
});

test("the agent is told when one folder holds nearly everything, except where learning groups by kind", () => {
  const outlineIn = (purpose: "general" | "learn") => {
    const here = store.createSpace(`Japan ${purpose}`, purpose).id;
    const tools = new LibraryTools(
      store,
      () => Promise.reject(new Error("no web")),
      here,
      () => {},
    );
    for (const [i, folder] of [
      ...Array.from({ length: 5 }, () => "Japan Jobs / Living"),
      ...Array.from({ length: 4 }, () => "Japan Jobs / Visa"),
      "Learning",
    ].entries())
      store.saveSource(here, source({ folder, url: `https://example.com/${purpose}-${i}` }));
    return tools;
  };
  const warning = '"Japan Jobs" holds nearly everything, 9 of 10';
  expect(outlineIn("learn").outline()).not.toContain(warning);
  const tools = outlineIn("general");
  expect(tools.outline()).toContain(warning);
  const after = tools.moveFolders([
    { from: "Japan Jobs / Living", to: "Living" },
    { from: "Japan Jobs / Visa", to: "Visa" },
  ]);
  expect(after).toBe("- Learning: 1\n- Visa: 4\n- Living: 5");
});

test("repeats from before they could be monthly keep their days and time", () => {
  store.close();
  const db = new Database(join(dir, "library.db"));
  db.exec(
    `ALTER TABLE schedules DROP COLUMN rule; ALTER TABLE schedules DROP COLUMN background;
     ALTER TABLE schedules ADD COLUMN days TEXT NOT NULL; ALTER TABLE schedules ADD COLUMN time TEXT NOT NULL;
     ALTER TABLE turns DROP COLUMN repeat; ALTER TABLE spaces DROP COLUMN seenAt; ALTER TABLE spaces DROP COLUMN rules; DROP TABLE practice;
     ALTER TABLE workers DROP COLUMN team; ALTER TABLE workers DROP COLUMN claims; ALTER TABLE sources DROP COLUMN claims; DROP TABLE tableChanges; DROP TABLE tables;
     DROP TABLE plans; CREATE TABLE roadmaps (spaceId TEXT PRIMARY KEY, roadmap TEXT NOT NULL, movedAt TEXT NOT NULL);
     INSERT INTO schedules (id, spaceId, title, brief, zone, paused, main, days, time)
       VALUES ('s', '${space}', 'Jobs', 'Find jobs', 'Asia/Tokyo', 0, '{}', '[1,4]', '07:30');
     DROP TABLE links; ALTER TABLE sources DROP COLUMN waiting; ${UNVERSION} PRAGMA user_version = 26`.replaceAll(
      "TEXT NOT NULL",
      "TEXT NOT NULL DEFAULT ''",
    ),
  );
  db.close();
  store = new Store(dir);
  expect(store.schedules(space)).toMatchObject([
    { when: { every: "week", days: [1, 4], time: "07:30" }, background: true, paused: false },
  ]);
});

test("a roadmap from before plans becomes the first plan, with its ticks and its draft", () => {
  store.close();
  const db = new Database(join(dir, "library.db"));
  const old = (goal: string, done: boolean) => ({
    goal,
    stages: [
      { name: "Lines", result: "R", tasks: [{ id: `t-${goal}`, title: "Line", how: "H", done }] },
    ],
  });
  db.exec(`DROP TABLE plans; DROP TABLE links; ALTER TABLE sources DROP COLUMN waiting; ${UNVERSION} PRAGMA user_version = 30;
    CREATE TABLE roadmaps (spaceId TEXT PRIMARY KEY, roadmap TEXT NOT NULL, movedAt TEXT NOT NULL)`);
  db.query("INSERT INTO roadmaps VALUES (?, ?, ?)").run(
    space,
    JSON.stringify({ ...old("New", false), draft: { old: old("Draw", true) } }),
    "2026-12-31T00:00:00.000Z",
  );
  db.close();
  store = new Store(dir);
  expect(store.plans(space)).toMatchObject([
    { id: space, goal: "New", learning: true, draft: { old: { goal: "Draw" } } },
  ]);
  store.settlePlan(space, space, "old");
  expect(store.plan(space, space)).toMatchObject({
    id: space,
    goal: "Draw",
    stages: [{ name: "Lines", tasks: [{ id: "t-Draw", done: true }] }],
  });
  expect(store.plan(space, space)).not.toHaveProperty("draft");
});

test("any goal can have a plan, and the agent changes single tasks in it", () => {
  const cards: Card[] = [];
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
    (card) => String(cards.push(card)),
  );
  tools.setPlan({
    goal: "Move",
    learning: false,
    stages: [
      { name: "Paperwork", tasks: [{ title: "Sign", wait: "the owner sends it" }] },
      { name: "The move", tasks: [{ title: "Book a van", day: "2027-02-01" }] },
    ],
  });
  tools.setPlan({
    goal: "Ask",
    learning: false,
    stages: [{ name: "", tasks: [{ title: "Pets?" }] }],
  });
  const [list, move] = store.plans(space);
  // A plain list needs no yes, and research is only for learning.
  expect([list!.draft, move!.draft]).toEqual([undefined, { old: null }]);
  expect(cards).toMatchObject([{ planId: move!.id }, { planId: list!.id }]);
  const now = tools.plansNow();
  expect(now).toContain("waits until the owner sends it");
  expect(now).toMatch(/Later, with a day or waiting:\n.*Book a van.*by 2027-02-01/);

  const sign = move!.stages[0]!.tasks[0]!;
  tools.changePlan({
    id: move!.id,
    change: [{ id: sign.id, wait: "" }],
    add: [
      { title: "Pack", stage: "the MOVE" },
      { title: "Clean", stage: "After" },
      { title: "Read it" },
    ],
  });
  const changed = store.plan(space, move!.id)!;
  expect(changed.stages.map((s) => [s.name, ...s.tasks.map((t) => t.title)])).toEqual([
    ["Paperwork", "Sign", "Read it"],
    ["The move", "Book a van", "Pack"],
    ["After", "Clean"],
  ]);
  expect(changed.stages[0]!.tasks[0]).not.toHaveProperty("wait");

  // What the user wrote is not lost when the agent sends the whole plan again.
  store.editPlan(
    space,
    move!.id,
    [{ do: "add task", stage: changed.stages[0]!.id, task: { id: "own", title: "Call mom" } }],
    true,
  );
  const again = {
    goal: "Move",
    learning: false,
    stages: [{ name: "All", tasks: [{ title: "Go" }] }],
  };
  expect(() => tools.setPlan(again, { id: move!.id })).toThrow('"Call mom", id own');
  tools.changePlan({ id: move!.id, deletePlan: true });
  expect(store.plans(space)).toHaveLength(1);
  store.restorePlan(space, move!.id);
  expect(tasksOf(store.plan(space, move!.id)!)).toHaveLength(6);
});

test("every change by hand can be taken back", () => {
  const task = (id: string) => ({ id, title: id, done: false });
  const plan = {
    goal: "G",
    learning: false,
    stages: [
      {
        id: "a",
        name: "A",
        result: "R",
        tasks: [task("1"), { ...task("2"), wait: "mail", done: true }],
      },
      { id: "b", name: "B", tasks: [task("3")] },
    ],
  };
  const edits: PlanEdit[] = [
    { do: "rename", goal: "H" },
    { do: "add task", stage: "a", task: { id: "4", title: "New" } },
    { do: "set task", id: "1", task: { title: "First", day: "2027-02-03" }, stage: "b" },
    { do: "set task", id: "2", task: { wait: "", done: false } },
    { do: "remove task", id: "3" },
    { do: "add stage", id: "c", name: "C" },
    { do: "rename stage", id: "b", name: "BB" },
    { do: "remove stage", id: "a" },
  ];
  const { after, undo } = editPlan(plan, edits);
  expect(after).toMatchObject({ goal: "H", stages: [{ name: "BB" }, { name: "C" }] });
  expect(editPlan(after, undo).after).toEqual(plan);
  for (const edit of edits) {
    const one = editPlan(plan, [edit]);
    expect(editPlan(one.after, one.undo).after).toEqual(plan);
  }
});

test("coming up holds what is late or close, from accepted plans, the first day first", () => {
  const plan = (id: string, ...days: string[]) => ({
    id,
    goal: id,
    learning: false,
    stages: [
      { id, name: "", tasks: days.map((day) => ({ id: day, title: day, day, done: false })) },
    ],
  });
  const soon = comingUp(
    [
      plan("a", "2027-03-01", "2027-02-27"),
      plan("b", "2027-02-20", "2027-04-01"),
      { ...plan("c", "2027-03-01"), draft: { old: null } },
    ],
    "2027-02-28",
  );
  expect(soon.map((t) => [t.plan.id, t.days])).toEqual([
    ["b", -8],
    ["a", -1],
    ["a", 1],
  ]);
});

test("a tick keeps its time, also when it is taken back and undone", () => {
  const plan = {
    goal: "G",
    learning: false,
    stages: [{ id: "a", name: "A", tasks: [{ id: "1", title: "One", done: false }] }],
  };
  const tick = (done: boolean): PlanEdit => ({ do: "set task", id: "1", task: { done } });
  const on = editPlan(plan, [tick(true)]);
  const at = on.after.stages[0]!.tasks[0] as { doneAt?: string };
  expect(Date.parse(at.doneAt!)).toBeGreaterThan(Date.now() - 5_000);
  expect(editPlan(on.after, on.undo).after).toEqual(plan);
  const off = editPlan(on.after, [tick(false)]);
  expect(off.after).toEqual(plan);
  expect(editPlan(off.after, off.undo).after).toEqual(on.after);
});

test("one drawing keeps its versions by day, and each can come out again", async () => {
  const sent = (byte: number) => ({
    kind: "image" as const,
    name: `head-${byte}.webp`,
    bytes: new Uint8Array([byte]),
    width: 1,
    height: 1,
  });
  const turn = startTurn(store, space, "My head", [sent(1), sent(2), sent(3)]);
  const [first, second, third] = turn.attachments.map((a) => a.id);
  const tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const about = { labels: ["Mine"], folder: "My work / Head" };
  await tools.saveFile({
    ...about,
    id: first!,
    title: "My work: head",
    reason: "Guidelines, 30% done",
    text: "A ball with a cross",
  });
  const work = store.sources(space)[0]!;
  expect(work.versions).toEqual([]);
  await tools.addVersion({ of: work.id, id: first!, note: "x" }).then(
    () => expect.unreachable(),
    (e: Error) => expect(e.message).toContain("already"),
  );

  // The second comes from the chat. The third was kept as an item of its own before.
  await tools.addVersion({
    of: work.id,
    id: second!,
    note: "The jaw is in, but too wide",
    reason: "Half done",
    text: "A jawline",
  });
  await tools.saveFile({ ...about, id: third!, title: "Finished", reason: "Done", text: "Hair" });
  const alone = store.sources(space).find((s) => s.title === "Finished")!;
  await tools.addVersion({ of: work.id, id: alone.id, note: "Hair, and a narrower jaw" });
  await tools.addVersion({ of: work.id, id: work.id, note: "Guidelines", day: "2026-12-30" });
  const now = store.sources(space);
  expect(now.map((s) => [s.id, s.reason])).toEqual([[work.id, "Half done"]]);
  const { versions } = now[0]!;
  expect(versions.map((v) => v.note)).toEqual([
    "Guidelines",
    "The jaw is in, but too wide",
    "Hair, and a narrower jaw",
  ]);
  expect(versions[0]!.at).toBe("2026-12-30");
  expect(versions[1]!.at).toBe(store.turns(space)[0]!.startedAt!);

  // The newest stands for the whole, and every one can be looked at and found.
  const byte = async (number?: number) => (await tools.picture(work.id, number))?.bytes[0];
  expect([await byte(), await byte(1), await byte(2), await byte(3)]).toEqual([3, 1, 2, 3]);
  expect(tools.caption(work.id, 1)).toContain("Version 1");
  for (const word of ["jawline", "hair", "cross"])
    expect(store.search(space, word).map((h) => h.source.id)).toEqual([work.id]);
  expect(store.source(space, alone.id)?.id).toBe(work.id);
  expect(() => tools.delete([alone.id])).toThrow("one version");

  // Deleting and restoring keeps them together, and a sent picture is not saved twice.
  store.remove(space, work.id);
  expect(store.sources(space)).toEqual([]);
  expect(store.deleted(space).map((s) => s.id)).toEqual([work.id]);
  store.restore(space, work.id);
  expect(store.sources(space)[0]!.versions).toHaveLength(3);
  expect(
    await tools.saveFile({ ...about, id: second!, title: "T", reason: "R", text: "x" }),
  ).toContain("Already");

  // Two of one day stay apart, in the order of their times on the user's clock.
  const at = (id: string, time: string) =>
    tools.addVersion({ of: work.id, id, note: time, day: "2026-12-31", time });
  const [, jawline] = store.source(space, work.id)!.versions;
  await at(alone.id, "21:30");
  const told = await at(jawline!.id, "08:10");
  expect(told).toContain('"at":"2026-12-31 08:10"');
  expect(told).toContain('"at":"2026-12-31 21:30"');
  expect(store.source(space, work.id)!.versions.map((v) => v.note)).toEqual([
    "Guidelines",
    "08:10",
    "21:30",
  ]);
  expect(
    tools.addVersion({ of: work.id, id: work.id, note: "x", day: "2999-01-01" }),
  ).rejects.toThrow("still to come");

  tools.takeOutVersion(work.id, alone.id);
  expect(store.source(space, alone.id)).toMatchObject({ title: "Finished", versions: [] });
  expect(store.source(space, work.id)!.versions).toHaveLength(2);
});
