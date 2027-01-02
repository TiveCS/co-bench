import { beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Agent, type Ask, LimitError } from "../server/agent.ts";
import { summary } from "../server/conversation.ts";
import { Skills } from "../server/skills.ts";
import { standIn, standInFetcher, standInLook, standInReader } from "../server/stand-in.ts";
import { type NewPrompt, Store } from "../server/store.ts";
import { Turns } from "../server/turns.ts";
import { readUpload } from "../server/uploads.ts";
import type { Space, SpaceEvent } from "../shared/types.ts";

let dir: string;
let store: Store;
let space: Space;
let turns: Turns;
let asked: (Ask & { finish: (answer?: string) => void; fail: (error: Error) => void })[];

const agent: Agent = {
  login: () => Promise.reject(new Error("not needed")),
  gemini: standIn().gemini,
  judge: standIn().judge,
  ask: (ask) =>
    new Promise((resolve, reject) => {
      ask.signal.addEventListener("abort", () => reject(new Error("stopped")));
      asked.push({ ...ask, finish: (answer = "ok") => resolve(answer), fail: reject });
    }),
};
function open() {
  asked = [];
  store = new Store(dir);
  turns = new Turns(
    store,
    agent,
    standInReader,
    standInLook,
    new Skills(join(dir, "skills"), standInFetcher),
  );
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-queue-"));
  open();
  space = store.createSpace("Drawing", "learn");
});

const prompt = (question: string, more: Partial<NewPrompt> = {}): NewPrompt => ({
  question,
  attachments: [],
  about: [],
  skill: null,
  choice: { model: null, effort: null },
  ...more,
});
const settle = () => Bun.sleep(15);
const running = () => asked.at(-1)!;
const waiting = () => store.queue(space.id).waiting.map((w) => w.question);
const talk = () => store.turns(space.id).map((t) => `${t.question} ${t.status}`);
const idOf = (question: string) =>
  store.queue(space.id).waiting.find((w) => w.question === question)!.id;
const file = (name: string, text: string) => readUpload(new File([text], name));

test("waiting prompts run one by one, in order, with their own files, skill and model", async () => {
  expect(turns.ask(space, prompt("one"))?.status).toBe("running");
  const attachments = [await file("a.txt", "palm first")];
  const choice = { model: "opus", effort: "high" as const };
  expect(turns.ask(space, prompt("two", { attachments, skill: "roadmap", choice }))).toBeNull();
  turns.ask(space, prompt("three"));
  await settle();
  expect(asked).toHaveLength(1);
  expect(talk()).toEqual(["one running"]);
  running().finish();
  await settle();
  expect(running()).toMatchObject({
    question: "two",
    skill: "roadmap",
    choice,
    attachments: [{ name: "a.txt", kind: "text", text: "palm first" }],
  });
  expect(running().history.map((t) => t.question)).toEqual(["one"]);
  expect(waiting()).toEqual(["three"]);
  running().finish();
  await settle();
  running().finish();
  await settle();
  expect(talk()).toEqual(["one done", "two done", "three done"]);
});

test("Stop and a failed answer pause the rest, and something new can still be asked", async () => {
  for (const question of ["one", "two", "three"]) turns.ask(space, prompt(question));
  await settle();
  turns.stop(space.id);
  await settle();
  expect(store.queue(space.id).paused).toBe("stopped");
  expect(asked).toHaveLength(1);
  // It runs now, and the others keep waiting after it.
  expect(turns.ask(space, prompt("new"))?.question).toBe("new");
  await settle();
  running().finish();
  await settle();
  expect(talk()).toEqual(["one stopped", "new done"]);
  turns.goOn(space.id);
  await settle();
  running().fail(new Error("limit reached"));
  await settle();
  expect(store.queue(space.id)).toMatchObject({
    paused: "failed",
    waiting: [{ question: "three" }],
  });
  // The conversation reads in the order it happened.
  expect(talk()).toEqual(["one stopped", "new done", "two failed"]);
});

test("another model takes over the failed question first, then everything that waits", async () => {
  for (const question of ["one", "two"]) turns.ask(space, prompt(question));
  await settle();
  const resetsAt = new Date(Date.now() + 60_000).toISOString();
  running().fail(new LimitError("Your plan is used up.", resetsAt));
  await settle();
  expect(store.turns(space.id).at(-1)).toMatchObject({ status: "failed", planLimit: { resetsAt } });
  const choice = { model: "gemini-4-neon", effort: null };
  turns.handOver(space.id, choice);
  turns.ask(space, prompt("one", { choice }));
  await settle();
  expect(running()).toMatchObject({ question: "one", choice });
  running().finish();
  await settle();
  expect(running()).toMatchObject({ question: "two", choice });
});

test("when the agent asks something, the rest waits for the answer and then goes on", async () => {
  turns.ask(space, prompt("one"));
  turns.ask(space, prompt("two"));
  await settle();
  running().tools.card({
    kind: "questions",
    questions: [
      {
        text: "Paper or screen?",
        several: false,
        options: [{ name: "Paper" }, { name: "Screen" }],
      },
    ],
  } as Parameters<Ask["tools"]["card"]>[0]);
  running().finish();
  await settle();
  expect(store.queue(space.id)).toMatchObject({ paused: "asked", waiting: [{ question: "two" }] });
  turns.ask(space, prompt("Paper or screen? Paper"));
  await settle();
  expect(running().question).toBe("Paper or screen? Paper");
  running().finish();
  await settle();
  expect(running().question).toBe("two");
});

test("an edit changes words and files, and a prompt never starts while it is edited", async () => {
  turns.ask(space, prompt("one"));
  const attachments = [await file("old.txt", "old"), await file("kept.txt", "kept")];
  turns.ask(space, prompt("two", { attachments }));
  turns.ask(space, prompt("three"));
  const [{ id, attachments: before }] = store.queue(space.id).waiting as [
    ReturnType<Store["queue"]>["waiting"][number],
  ];
  turns.hold(space.id, id, true);
  await settle();
  running().finish();
  await settle();
  expect(asked).toHaveLength(1);
  const path = join(dir, "attachments", space.id, before[0]!.id);
  expect(existsSync(path)).toBe(true);
  expect(
    turns.edit(space.id, id, "two, better", [], [before[1]!.id], [await file("new.txt", "new")]),
  ).toBe(true);
  await settle();
  expect(running().question).toBe("two, better");
  expect(running().attachments.map((a) => a.name)).toEqual(["kept.txt", "new.txt"]);
  expect(existsSync(path)).toBe(false);
  // It started, so it can no longer change.
  expect(turns.edit(space.id, id, "late", [], [], [])).toBe(false);
  expect(turns.cancel(space.id, id, true)).toBe(false);
});

test("a canceled prompt never runs, and Undo puts it back in its place", async () => {
  for (const question of ["one", "two", "three"]) turns.ask(space, prompt(question));
  const two = idOf("two");
  turns.cancel(space.id, two, true);
  expect(waiting()).toEqual(["three"]);
  turns.cancel(space.id, two, false);
  expect(waiting()).toEqual(["two", "three"]);
  turns.cancel(space.id, two, true);
  await settle();
  running().finish();
  await settle();
  running().finish();
  await settle();
  expect(talk()).toEqual(["one done", "three done"]);
  // Nothing is running any more, so Undo starts it.
  turns.cancel(space.id, two, false);
  await settle();
  expect(running().question).toBe("two");
});

test("a restart keeps the queue but waits for the user, and forgets canceled prompts", async () => {
  turns.ask(space, prompt("one"));
  turns.ask(space, prompt("two", { attachments: [await file("a.txt", "a")] }));
  turns.ask(space, prompt("gone", { attachments: [await file("b.txt", "b")] }));
  const gone = store.queue(space.id).waiting[1]!;
  turns.cancel(space.id, gone.id, true);
  open();
  expect(store.queue(space.id)).toMatchObject({
    paused: "restarted",
    waiting: [{ question: "two" }],
  });
  expect(existsSync(join(dir, "attachments", space.id, gone.attachments[0]!.id))).toBe(false);
  turns.goOn(space.id);
  await settle();
  expect(running().attachments.map((a) => a.name)).toEqual(["a.txt"]);
});

test("deleting a space stops its queue, and an old pause does not hold a new queue", async () => {
  turns.ask(space, prompt("one"));
  turns.ask(space, prompt("two"));
  await settle();
  turns.stop(space.id);
  store.deleteSpace(space.id);
  await settle();
  turns.goOn(space.id);
  await settle();
  expect(asked).toHaveLength(1);
  store.restoreSpace(space);
  turns.cancel(space.id, idOf("two"), true);
  store.pauseQueue(space.id, "stopped");
  turns.ask(space, prompt("three"));
  turns.ask(space, prompt("four"));
  await settle();
  running().finish();
  await settle();
  expect(running().question).toBe("four");
});

test("every open page hears about the queue", async () => {
  const heard: SpaceEvent[] = [];
  const stop = turns.listen(space.id, (event) => heard.push(structuredClone(event)));
  turns.ask(space, prompt("one"));
  turns.ask(space, prompt("two"));
  const queues = heard.flatMap((e) =>
    "queue" in e ? [e.queue.waiting.map((w) => w.question)] : [],
  );
  expect(queues).toEqual([[], [], ["two"]]);
  expect(heard.some((e) => "turn" in e && e.turn.question === "one")).toBe(true);
  stop();
});

test("what the user thinks of their own work reaches the agent only after it has judged", async () => {
  const plan = store.addPlan(space.id, {
    goal: "Draw",
    learning: true,
    stages: [{ id: "s", name: "Lines", tasks: [{ id: "t", title: "Boxes", done: false }] }],
  });
  const self = { taskId: "t", result: "good enough", why: "They look neat" } as const;
  const own = {
    kind: "self" as const,
    title: "You: Good enough",
    sourceId: null,
    picture: null,
    text: "",
    self,
  };
  // It also survives waiting in the queue.
  turns.ask(space, prompt("one"));
  turns.ask(space, prompt("Review my work: Boxes.", { about: [own] }));
  await settle();
  running().finish();
  await settle();
  // It did not judge yet. What it reads of this try later must not tell it either.
  running().finish("Send me a sharper photo.");
  await settle();
  turns.ask(space, prompt("Review my work: Boxes.", { about: [own] }));
  await settle();
  const ask = running();
  expect(summary(ask.history, (at) => at)).toContain("Review my work");
  expect(summary(ask.history, (at) => at)).not.toContain("Good enough");
  const { tools, ...given } = ask;
  expect(given.about).toEqual([]);
  expect(JSON.stringify({ ...given, history: [] })).not.toContain("neat");

  const point = { what: "W", where: "P" };
  const review = { title: "Boxes", taskId: "t", next: "N", good: [], missing: [point] };
  expect(tools.review({ ...review, result: "not yet" })).toContain("They look neat");
  // One view belongs to one review.
  expect(tools.review({ ...review, result: "not yet" })).not.toContain("They look neat");
  ask.finish();
  await settle();
  const [first, second] = store.turns(space.id).at(-1)!.cards;
  expect(first).toMatchObject({ mine: { result: "good enough", why: "They look neat" } });
  expect(second).not.toHaveProperty("mine");
  expect(store.plan(space.id, plan.id)!.stages[0]!.tasks[0]!.done).toBe(false);
});
