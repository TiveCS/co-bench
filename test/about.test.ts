import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addFile } from "../server/adding.ts";
import type { Pointed } from "../server/agent.ts";
import { content } from "../server/claude.ts";
import { geminiContent } from "../server/gemini.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { Store } from "../server/store.ts";
import type { Source, Subject } from "../shared/types.ts";

let dir: string;
let store: Store;
let tools: LibraryTools;
let hands: Source;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-about-"));
  store = new Store(dir);
  const space = store.createSpace("Drawing", "learn").id;
  tools = new LibraryTools(
    store,
    () => Promise.reject(new Error("no web")),
    space,
    () => {},
  );
  const pdf = await Bun.file(join(import.meta.dir, "fixtures/hands.pdf")).bytes();
  hands = (await addFile(store, space, new File([pdf], "hands.pdf"))).source;
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const about = (subject: Partial<Subject>): Subject => ({
  kind: "source",
  title: "hands",
  sourceId: hands.id,
  picture: null,
  text: "",
  ...subject,
});

test("a whole source is only named, so the agent opens the parts it needs", async () => {
  expect(await tools.point(about({}))).toEqual({
    title: "hands",
    image: null,
    text: `The source "hands", id ${hands.id}. Open it with read_source.`,
  });
});

test("a page, a step and a passage arrive exactly as the user saw them", async () => {
  const page = await tools.point(about({ kind: "picture", title: "Page 2, hands", picture: 2 }));
  expect(page.text).toStartWith(`Exactly page 2 of "hands", id ${hands.id}.`);
  expect(page.image!.bytes).toEqual((await tools.picture(hands.id, 2))!.bytes);

  const step = await tools.point(
    about({ kind: "step", title: "Step 1: Box", picture: 1, text: "Draw it." }),
  );
  expect(step.text).toStartWith("Step 1: Box\nDraw it.");
  expect(step.image).not.toBeNull();

  const passage = about({ kind: "text", picture: 2, text: "Knuckles sit on a curve" });
  expect(await tools.point(passage)).toMatchObject({
    image: null,
    text: `A passage from page 2 of "hands", id ${hands.id}:\n"""\nKnuckles sit on a curve\n"""`,
  });
  expect((await tools.point({ ...passage, sourceId: null, picture: null })).text).toStartWith(
    "A passage from this conversation:",
  );
});

test("what is gone is said to be gone, and the words the user saw still arrive", async () => {
  const gone = { sourceId: "gone" };
  expect(await tools.point(about(gone))).toMatchObject({
    image: null,
    text: '"hands". Its source is no longer in the library.',
  });
  const step = await tools.point(about({ ...gone, kind: "step", picture: 1, text: "Draw it." }));
  expect(step).toMatchObject({ image: null });
  expect(step.text).toContain("Draw it.");
  const missing = await tools.point(about({ kind: "picture", picture: 9 }));
  expect(missing).toMatchObject({ image: null });
  expect(missing.text).toEndWith("It could not be opened.");
});

test("Claude and Gemini both get it before the question, with the picture", () => {
  const pointed: Pointed[] = [
    {
      title: "Page 2",
      text: "Exactly page 2.",
      image: { bytes: new Uint8Array([1]), type: "image/webp" },
    },
  ];
  const ask = { question: "Why?", skill: null, attachments: [], about: pointed };
  expect(content(ask, [])).toEqual([
    { type: "text", text: "The user asks about this: Exactly page 2." },
    { type: "image", source: { type: "base64", media_type: "image/webp", data: "AQ==" } },
    { type: "text", text: "Why?" },
  ]);
  expect(
    geminiContent({ ...ask, history: [], skills: {} as never, tools: { dayOf: String } }),
  ).toEqual([
    { type: "text", text: "The user asks about this: Exactly page 2." },
    { type: "image", mimeType: "image/webp", data: "AQ==" },
    { type: "text", text: "Why?" },
  ]);
});
