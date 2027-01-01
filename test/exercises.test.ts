import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "../server/app.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { Skills } from "../server/skills.ts";
import { standIn, standInFetcher, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";
import { checkWriting, strokesOf } from "../server/strokes.ts";
import { problem } from "../shared/cards.ts";
import {
  ExercisesInput,
  type ItemInput,
  judge,
  NEVER,
  type Practice,
  practiced,
  type Reply,
  toJudge,
} from "../shared/exercises.ts";
import { even, follow, type Ink } from "../shared/strokes.ts";
import type { Turn } from "../shared/types.ts";
import { startTurn } from "./start-turn.ts";

const item = (answer: ItemInput["answer"], rest: Partial<ItemInput> = {}) =>
  ExercisesInput.items.element.parse({
    skill: "S",
    task: "T",
    solution: "The solution.",
    answer,
    ...rest,
  });
const said = (answer: ItemInput["answer"], reply: Reply) =>
  judge(item(answer), reply, checkWriting);
const write = (...texts: string[]): Reply => ({ by: "write", texts });
const draw = (ink: Ink[][], helped = false): Reply => ({ by: "draw", ink, brush: true, helped });
const inkOf = (character: string) =>
  strokesOf(character)!.map((p) => even(follow(p)).map(([x, y], i): Ink => [x, y, null, i]));

test("code judges only what has one right answer, and never guesses about the rest", () => {
  const form = {
    by: "write" as const,
    right: ["飲んで", "のんで"],
    wrong: [{ answer: "飲みて", why: "Not this one." }],
  };
  expect(said(form, write("飲んで。"))?.verdict).toBe("correct");
  expect(said(form, write(" のんで "))?.verdict).toBe("correct");
  expect(said(form, write("飲みて"))).toEqual({ verdict: "not yet", why: ["Not this one."] });
  expect(said(form, write("飲んでいる"))).toEqual({ verdict: null, why: [] });
  expect(said(form, write(""))).toBeNull();
  const text = { by: "write" as const, long: true, mustUse: [{ name: "〜ので", forms: ["ので"] }] };
  expect(said(text, write("雨でした。"))).toEqual({
    verdict: null,
    why: ["Not found in it: 〜ので."],
  });
  expect(said(text, write("雨なので、帰る。"))).toEqual({ verdict: null, why: [] });
});

test("a right fix or pick without a reason can be a guess, so it is only acceptable", () => {
  const fix = {
    by: "fix" as const,
    parts: ["友達に", "会うました"],
    wrong: 2,
    right: ["会いました"],
  };
  const fixed = (part: number, text: string, why = ""): Reply => ({ by: "fix", part, text, why });
  expect(said(fix, fixed(2, "会いました"))?.verdict).toBe("acceptable");
  expect(said(fix, fixed(2, "会いました", "い before ました"))?.verdict).toBeNull();
  expect(said(fix, fixed(1, "友達を"))?.why[0]).toContain("“友達に” was right");
  expect(said(fix, fixed(2, "会うました"))).toBeNull();
  expect(said(fix, fixed(3, "x"))).toBeNull();
  const pick = { by: "pick" as const, options: ["は", "が"], right: "が" };
  const picked = (option: string, why = ""): Reply => ({ by: "pick", option, why });
  expect(said(pick, picked("が"))?.verdict).toBe("acceptable");
  expect(said(pick, picked("は", "topic"))?.verdict).toBe("not yet");
  expect(said(pick, picked("が", "asks who"))?.verdict).toBeNull();
  expect(said(pick, picked("を"))).toBeNull();
});

test("writing with the guide on is not yet writing from memory", () => {
  const kanji = { by: "draw" as const, character: "右" };
  expect(said(kanji, draw(inkOf("右")))?.verdict).toBe("correct");
  expect(said(kanji, draw(inkOf("右"), true))?.verdict).toBe("acceptable");
  expect(said({ by: "draw" }, draw(inkOf("右")))).toEqual({ verdict: null, why: [] });
});

test("exercises that cannot work are sent back to the agent with the reason", () => {
  const wrong = (answer: ItemInput["answer"], rest?: Partial<ItemInput>) =>
    problem(
      { kind: "exercises", title: "T", items: [item(answer, rest)], outcomes: [null] },
      () => false,
      (c) => !!strokesOf(c),
    );
  expect(wrong({ by: "pick", options: ["a", "b"], right: "b" })).toBeNull();
  expect(wrong({ by: "pick", options: ["a", "b"], right: "c" })).toBeString();
  expect(wrong({ by: "fix", parts: ["a", "b"], wrong: 3 })).toBeString();
  expect(wrong({ by: "draw", character: "A" })).toBeString();
  expect(wrong({ by: "draw", character: "右" })).toBeNull();
});

test("something comes back until it is right on different days", () => {
  const on = (before: Practice | null, day: string, verdict: Practice["last"]["verdict"]) =>
    practiced(before, "S", { task: "T", said: "x", verdict, why: "" }, day);
  let p = on(null, "2027-01-01", "not yet");
  expect([p.due, p.streak]).toEqual(["2027-01-02", 0]);
  // Right a minute after seeing the answer says little.
  p = on(p, "2027-01-01", "correct");
  expect([p.due, p.streak]).toEqual(["2027-01-02", 0]);
  p = on(p, "2027-01-02", "correct");
  expect([p.due, p.streak]).toEqual(["2027-01-05", 1]);
  p = on(p, "2027-01-02", "correct");
  expect([p.due, p.streak]).toEqual(["2027-01-05", 1]);
  p = on(p, "2027-01-05", "correct");
  expect([p.due, p.streak]).toEqual(["2027-01-12", 2]);
  expect(on(p, "2027-01-12", "acceptable")).toMatchObject({ due: "2027-01-13", streak: 0 });
  p = on(on(p, "2027-01-12", "correct"), "2027-02-02", "correct");
  expect(on(p, "2027-04-03", "correct").due).toBe(NEVER);
});

let dir: string;
let store: Store;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-"));
  store = new Store(dir);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const ITEMS = [
  item({ by: "write", right: ["飲んで"] }, { skill: "て-form" }),
  item({ by: "write", fields: ["To a friend", "To your boss"] }, { skill: "Being late" }),
];
/** A finished message with two exercises. */
const quiz = (space: string) => {
  const turn = startTurn(store, space, "Quiz me");
  const at = store.addCard(turn, {
    kind: "exercises",
    title: "Quiz",
    items: ITEMS,
    outcomes: [null, null],
  });
  store.finishTurn({ ...turn, status: "done", answer: "Go." });
  return at;
};

test("the agent judges only what waits for it, and what it says is kept", () => {
  const { id: space } = store.createSpace("Japanese", "learn");
  const id = quiz(space);
  const shown: Turn[] = [];
  const tools = new LibraryTools(
    store,
    standInReader,
    space,
    () => {},
    () => "",
    (turn) => shown.push(turn),
  );
  const better = { reply: write("a", "b"), why: [], better: null, source: null, back: null };
  store.setOutcome(space, id, 1, { ...better, verdict: null });
  expect(store.practice(space)).toEqual([]);
  const question = toJudge(id, store.exercises(space, id)!);
  expect(question).toContain("To your boss: b");
  expect(question).toContain(`set id ${id}.`);
  const verdict = { verdict: "not yet" as const, why: "Too casual." };
  expect(() => tools.judgeAnswers(id, [{ number: 1, ...verdict }])).toThrow("does not wait");
  expect(() => tools.judgeAnswers("x:0", [{ number: 2, ...verdict }])).toThrow("no exercises");
  tools.judgeAnswers(id, [{ number: 2, ...verdict }]);
  expect(shown.at(-1)!.cards[0]).toMatchObject({
    outcomes: [null, { verdict: "not yet", why: ["Too casual."], back: { understood: false } }],
  });
  expect(() => tools.judgeAnswers(id, [{ number: 2, ...verdict }])).toThrow("does not wait");
  expect(tools.practice()).toContain("Too casual.");
  expect(tools.practiceNow()).toContain("Being late");
  expect(store.stopPractice(space, "Being late")).toBe(true);
  expect(store.stopPractice(space, "Being late")).toBe(false);
});

test("answers over the web are checked, and nothing from another space can be changed", async () => {
  const { id: space } = store.createSpace("Japanese", "learn");
  const { id: other } = store.createSpace("Other", "learn");
  const id = quiz(space);
  const server = serve({
    store,
    skills: new Skills(join(dir, "skills"), standInFetcher),
    agent: standIn(0),
    reader: standInReader,
    look: () => Promise.reject(new Error("Not here.")),
    page: new Response("") as never,
    port: 0,
    access: { address: null, password: null },
  });
  try {
    const post = (path: string, body: unknown) =>
      fetch(new URL(`/api/spaces/${path}`, server.url), {
        method: "POST",
        headers: { "content-type": "application/json", origin: server.url.origin },
        body: JSON.stringify(body),
      });
    const ok = await post(`${space}/exercises/${id}/0`, write("飲んで"));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as Turn).cards[0]).toMatchObject({
      outcomes: [{ verdict: "correct" }, null],
    });
    expect((await post(`${space}/exercises/${id}/0`, { by: "skip" })).status).toBe(200);
    for (const [path, body, status] of [
      [`${space}/exercises/${id}/0`, write("a", "b"), 400],
      [`${space}/exercises/${id}/0`, { by: "draw", ink: [] }, 400],
      [`${space}/exercises/${id}/7`, write("a"), 404],
      [`${space}/exercises/${id}/x`, write("a"), 404],
      [`${other}/exercises/${id}/0`, write("a"), 404],
      [`${other}/practice/stop`, { skill: "て-form" }, 404],
    ] as const)
      expect([path, (await post(path, body)).status]).toEqual([path, status]);
    const strokes = await fetch(new URL("/api/strokes/右", server.url));
    expect(await strokes.json()).toHaveLength(5);
    expect((await fetch(new URL("/api/strokes/A", server.url))).status).toBe(404);
  } finally {
    await server.stop(true);
  }
});
