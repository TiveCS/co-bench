import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Agent, AgentError, type Ask } from "../server/agent.ts";
import { Skills } from "../server/skills.ts";
import { standIn, standInFetcher, standInLook, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";
import { Turns } from "../server/turns.ts";
import type { Card } from "../shared/cards.ts";
import type { Space } from "../shared/types.ts";

type Asked = Ask & { finish: (answer?: string) => void; fail: (error: Error) => void };
let dir: string;
let store: Store;
let space: Space;
let turns: Turns;
let asked: Asked[];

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
  dir = mkdtempSync(join(tmpdir(), "co-bench-workers-"));
  open();
  space = store.createSpace("Drawing", "learn");
});

const settle = () => Bun.sleep(15);
const choice = { model: "opus", effort: "high" as const };
const say = (question: string, where = space) =>
  turns.ask(where, { question, attachments: [], about: [], skill: null, choice });
const mains = () => asked.filter((a) => a.role === "main");
const jobs = () => asked.filter((a) => a.role === "worker");
const states = (where = space) =>
  store
    .workers(where.id)
    .map((w) => `${w.title} ${w.status} ${w.tell}`)
    .toReversed();
/** Asks something, lets the agent hand over these jobs, and ends that answer. */
async function handOver(...titles: string[]) {
  say("Find out");
  await settle();
  const main = mains().at(-1)!;
  for (const title of titles) main.desk!.start({ title, brief: `About ${title}`, skill: null });
  main.finish();
  await settle();
}
const questions: Card = {
  kind: "questions",
  questions: [{ text: "Paper?", options: [{ label: "Yes" }, { label: "No" }] }],
} as never;

test("the user keeps talking while a worker works, and then hears the result", async () => {
  await handOver("Hands");
  expect(jobs()[0]).toMatchObject({ question: "About Hands", desk: null, history: [] });
  say("Something else");
  await settle();
  expect(mains()).toHaveLength(2);
  expect(mains()[1]!.desk!.outline()).toContain('"Hands"');
  say("And this");

  await jobs()[0]!
    .tools.save({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "T",
      reason: "R",
      labels: [],
      folder: "Hands",
    })
    .catch(() => {});
  jobs()[0]!.finish("Start with boxes.");
  await settle();
  // The running answer ends first. Then the result comes, and after that the waiting prompt.
  expect(mains()).toHaveLength(2);
  mains()[1]!.finish();
  await settle();
  expect(mains()[2]!.question).toContain("Start with boxes.");
  expect(mains()[2]!.choice).toEqual(choice);
  const last = store.turns(space.id).at(-1)!;
  expect(last).toMatchObject({ question: "", workers: [{ title: "Hands" }] });
  expect(states()).toEqual(["Hands done told"]);
  mains()[2]!.finish("Boxes.");
  await settle();
  expect(mains()[3]!.question).toBe("And this");
});

test("at most two run at once in all spaces, and the rest wait in line", async () => {
  await handOver("A", "B", "C");
  expect(states()).toEqual(["A running auto", "B running auto", "C waiting auto"]);
  const other = store.createSpace("Japanese", "learn");
  say("Find", other);
  await settle();
  const desk = mains().at(-1)!.desk!;
  expect(desk.start({ title: "D", brief: "D", skill: null })).toContain("waits in line");
  expect(() => desk.start({ title: "d ", brief: "D", skill: null })).toThrow("already does");
  expect(() => desk.start({ title: "E", brief: "E", skill: "nope" })).toThrow("no skill");
  store.setWorkerSettings({ max: 3, model: null, effort: null });
  turns.workers.next();
  expect(states()[2]).toBe("C running auto");
  // The space of the last one is deleted, so it never starts.
  turns.workers.stopAll(other.id);
  store.deleteSpace(other.id);
  for (const job of jobs()) job.finish();
  await settle();
  expect(jobs()).toHaveLength(3);
  expect(states(other)).toEqual(["D stopped auto"]);
});

test("workers that finish together are told in one answer", async () => {
  await handOver("A", "B");
  say("Talk");
  await settle();
  for (const job of jobs()) job.finish(`Report on ${job.question}`);
  await settle();
  mains().at(-1)!.finish();
  await settle();
  expect(
    store
      .turns(space.id)
      .at(-1)!
      .workers.map((w) => w.title),
  ).toEqual(["A", "B"]);
  expect(mains().at(-1)!.question).toContain("Report on About A");
  expect(mains().at(-1)!.question).toContain("Report on About B");
});

test("parts of one piece of work are told together, also when one of them fails", async () => {
  store.setWorkerSettings({ max: 3, model: null, effort: null });
  say("Look widely");
  await settle();
  const { desk, finish } = mains()[0]!;
  const part = (title: string) => ({ title, brief: title, skill: null, team: "Tea" });
  expect(() => desk!.start({ ...part("All"), skill: "wide-research" })).toThrow("for you");
  for (const title of ["A", "B", "C"]) desk!.start(part(title));
  finish();
  await settle();
  const [a, b] = jobs();
  await a!.claims.check([
    { text: "Start with one flat box for the palm.", source: "https://example.com/box-hands" },
  ]);
  a!.finish("Report A");
  b!.finish("Report B");
  await settle();
  expect(mains()).toHaveLength(1);
  // The others are not held back, and neither is the user.
  say("Talk");
  await settle();
  mains().at(-1)!.finish();
  await settle();
  expect(mains()).toHaveLength(2);
  jobs()[2]!.fail(new AgentError("The limit is reached."));
  await settle();
  expect(mains()).toHaveLength(3);
  const { question } = mains().at(-1)!;
  for (const words of ["Report A", "Report B", "one result", "not finished", "C."])
    expect(question).toContain(words);
  // What the workers checked is under the answer.
  expect(store.turns(space.id).at(-1)!.cards).toMatchObject([
    { kind: "claims", claims: [{ found: "yes" }] },
  ]);
  mains().at(-1)!.finish();
  await settle();
  // The part that failed can still run, and is then told alone.
  turns.workers.retry(space.id, store.workers(space.id).find((w) => w.title === "C")!.id);
  jobs().at(-1)!.finish("Report C");
  await settle();
  expect(mains().at(-1)!.question).toContain("Report C");
  expect(mains().at(-1)!.question).not.toContain("Report A");
});

test("stopping the last part tells the others, and a tap tells what is there already", async () => {
  say("Look widely");
  await settle();
  const { desk, finish } = mains()[0]!;
  for (const title of ["A", "B", "C"])
    desk!.start({ title, brief: title, skill: null, team: "Tea" });
  finish();
  await settle();
  jobs()[0]!.finish("Report A");
  await settle();
  expect(mains()).toHaveLength(1);
  turns.tell(space.id);
  await settle();
  expect(mains().at(-1)!.question).toContain("Report A");
  mains().at(-1)!.finish();
  await settle();
  jobs()[1]!.finish("Report B");
  await settle();
  expect(mains()).toHaveLength(2);
  turns.workers.stop(space.id, store.workers(space.id).find((w) => w.title === "C")!.id);
  await settle();
  expect(mains().at(-1)!.question).toContain("Report B");
});

test("a result waits while the agent's questions are open", async () => {
  await handOver("A");
  say("Interview me");
  await settle();
  mains().at(-1)!.tools.card(questions);
  mains().at(-1)!.finish();
  await settle();
  jobs()[0]!.finish("Found");
  await settle();
  expect(mains()).toHaveLength(2);
  say("Yes");
  await settle();
  expect(mains().at(-1)!.question).toBe("Yes");
  mains().at(-1)!.finish();
  await settle();
  expect(mains().at(-1)!.question).toContain("Found");
});

test("a stopped or failed worker never starts an answer, and can run again", async () => {
  await handOver("A", "B", "C");
  const [a, b, c] = store.workers(space.id).toReversed();
  expect(turns.workers.stop(space.id, c!.id)).toBe(true);
  expect(turns.workers.stop(space.id, a!.id)).toBe(true);
  jobs()[1]!.fail(new AgentError("The limit is reached."));
  await settle();
  expect(states()).toEqual(["A stopped auto", "B failed auto", "C stopped auto"]);
  expect(store.worker(space.id, b!.id)!.error).toBe("The limit is reached.");
  expect(turns.workers.stop(space.id, b!.id)).toBe(false);
  expect(mains()).toHaveLength(1);
  store.dismissWorker(space.id, b!.id);
  expect(turns.workers.retry(space.id, b!.id)).toBe(true);
  expect(turns.workers.retry(space.id, b!.id)).toBe(false);
  expect(store.worker(space.id, b!.id)).toMatchObject({ status: "running", dismissed: false });
  jobs().at(-1)!.finish("Now it works");
  await settle();
  expect(mains().at(-1)!.question).toContain("Now it works");
});

test("a result that could not be told waits for a tap", async () => {
  await handOver("A");
  jobs()[0]!.finish("Found");
  await settle();
  turns.stop(space.id);
  await settle();
  expect(states()).toEqual(["A done tap"]);
  expect(mains()).toHaveLength(2);
  turns.tell(space.id);
  await settle();
  expect(mains().at(-1)!.question).toContain("Found");
  mains().at(-1)!.finish();
  await settle();
  expect(states()).toEqual(["A done told"]);
  turns.tell(space.id);
  await settle();
  expect(mains()).toHaveLength(3);
});

test("after a restart nothing runs until the user asks", async () => {
  await handOver("A", "B", "C");
  say("Talk");
  await settle();
  jobs()[0]!.finish("Found");
  await settle();
  store.close();
  open();
  expect(states()).toEqual(["A done tap", "B failed auto", "C failed auto"]);
  turns.workers.next();
  await settle();
  expect(asked).toEqual([]);
});

test("the model is the one named for the job, then the user's, then a good fit", async () => {
  say("Go");
  await settle();
  const { desk } = mains()[0]!;
  const job = (title: string) => ({ title, brief: "B", skill: null });
  store.setWorkerSettings({ max: 4, model: null, effort: null });
  desk!.start(job("A"));
  desk!.start({ ...job("B"), model: "haiku" });
  store.setWorkerSettings({ max: 4, model: "claude-sonnet-5-6", effort: "low" });
  desk!.start(job("C"));
  desk!.start({ ...job("D"), model: "opus" });
  await settle();
  expect(jobs().map((j) => j.choice)).toEqual([
    { model: "sonnet", effort: "medium" },
    { model: "haiku", effort: null },
    { model: "claude-sonnet-5-6", effort: "low" },
    { model: "opus", effort: "medium" },
  ]);
  store.setWorkerSettings({ max: 0, model: null, effort: null });
  expect(() => desk!.start(job("E"))).toThrow("turned workers off");
  mains()[0]!.finish();
  await settle();
  say("Again");
  await settle();
  expect(mains()[1]!.desk).toBeNull();
});

test("what workers used counts in the totals", async () => {
  await handOver("A");
  const usage = {
    model: "claude-sonnet-5-6",
    effort: "medium",
    tokens: { read: 10, cached: 0, written: 5 },
  };
  jobs()[0]!.onUsage(usage);
  jobs()[0]!.finish();
  await settle();
  expect(store.modelTotals(new Date(0))).toMatchObject([{ answers: 1, tokens: usage.tokens }]);
});
