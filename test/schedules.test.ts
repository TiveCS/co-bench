import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Agent, Ask } from "../server/agent.ts";
import { libraryServer } from "../server/claude.ts";
import { JobTools } from "../server/job-tools.ts";
import { ProfileTools } from "../server/profile-tools.ts";
import { Gone } from "../server/reader.ts";
import { Skills } from "../server/skills.ts";
import { standIn, standInFetcher, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";
import { Turns } from "../server/turns.ts";
import type { ScheduleChange } from "../server/schedules.ts";
import { JOB_RESEARCH, type JobInput } from "../shared/jobs.ts";
import { nextRun } from "../shared/schedule.ts";
import type { PlanLimit, Space } from "../shared/types.ts";

let dir: string;
let store: Store;
let turns: Turns;
let space: Space;
let limits: PlanLimit[];
let gone: Set<string>;
let asked: (Ask & { finish: (answer?: string) => void })[];

const agent: Agent = {
  login: async () => ({
    ok: true,
    standIn: true,
    account: { limits } as never,
    models: [],
  }),
  gemini: standIn().gemini,
  judge: standIn().judge,
  ask: (ask) =>
    new Promise((resolve, reject) => {
      ask.signal.addEventListener("abort", () => reject(new Error("stopped")));
      asked.push({ ...ask, finish: (answer = "ok") => resolve(answer) });
    }),
};
const look = async (url: string) => {
  if (gone.has(url)) throw new Gone("gone");
  if (url.includes("closed-door")) throw new Error("403");
  return "Hoshi is hiring";
};
const main = { model: "opus", effort: "high" as const };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-schedules-"));
  store = new Store(dir);
  asked = [];
  limits = [];
  gone = new Set();
  turns = new Turns(store, agent, standInReader, look, new Skills(join(dir, "s"), standInFetcher));
  space = store.createSpace("Work", "learn");
  store.setZone("Asia/Tokyo");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const prompt = (question: string) => ({
  question,
  attachments: [],
  about: [],
  skill: null,
  choice: main,
});
const settle = () => Bun.sleep(15);
const job = (slug: string, more: Partial<JobInput> = {}): JobInput => ({
  url: `https://hoshi.example/${slug}`,
  title: slug,
  company: "Hoshi",
  place: "Tokyo",
  remote: null,
  pay: null,
  language: null,
  visa: null,
  experience: null,
  skills: [],
  fit: "strong",
  why: "It fits.",
  gaps: [],
  ...more,
});
const tools = () =>
  new JobTools(
    store,
    look,
    space.id,
    () => {},
    () => {},
    { schedules: turns.schedules, main },
  );
const add = (more: ScheduleChange = {}) =>
  turns.schedules.add(space.id, {
    title: "Jobs",
    brief: "Find jobs",
    when: { every: "week", days: [1], time: "07:00" },
    background: true,
    choice: main,
    ...more,
  });
const daily = (more: ScheduleChange = {}) =>
  add({ title: "Practice", brief: "Quiz me", background: false, ...more });
const one = () => store.schedules(space.id)[0]!;
const later = (iso: string, ms = 1000) => new Date(Date.parse(iso) + ms);

test("saving a job again keeps what the user decided, and opens a closed one again", async () => {
  await tools().save([job("api")]);
  const [first] = store.jobs(space.id);
  store.markJobs(space.id, [first!.id], { status: "no", note: "Too far", closed: true });
  const again = tools();
  // The same ad through another address, and the same job on another site.
  await again.save([
    job("api", { url: "https://www.hoshi.example/api/?utm_source=x", why: "Now remote." }),
    job("api", { url: "https://board.example/77" }),
  ]);
  expect(again.added).toBe(0);
  expect(store.jobs(space.id)).toMatchObject([
    {
      id: first!.id,
      status: "no",
      note: "Too far",
      closedAt: null,
      url: first!.url,
      checked: true,
    },
  ]);
  store.markJobs(space.id, [first!.id], { status: "applied" });
  expect(store.jobs(space.id)[0]).toMatchObject({ status: "applied", note: null });
});

test("a job is saved only when its page is there, and says when nobody could check it", async () => {
  gone.add("https://hoshi.example/gone");
  const said = await tools().save([
    job("gone"),
    job("closed-door"),
    job("li", { url: "https://www.linkedin.com/jobs/view/1" }),
  ]);
  expect(said).toContain("There is no page");
  expect(said).toContain("LinkedIn does not allow programs");
  expect(store.jobs(space.id)).toMatchObject([{ title: "closed-door", checked: false }]);
});

test("two jobs from one list page are not mixed up", async () => {
  const url = "https://hoshi.example/careers";
  const said = await tools().save([job("api", { url }), job("web", { url })]);
  expect(said).toContain("Give the page of this one job");
  expect(store.jobs(space.id)).toHaveLength(0);
});

test("a schedule runs when its time comes, once, and in the user's time zone", async () => {
  add();
  const due = one().nextAt!;
  expect(new Date(due).toISOString()).toEndWith("T22:00:00.000Z");
  await turns.schedules.tick(later(due, -2000));
  expect(asked).toHaveLength(0);
  // Three weeks off: one run, not three.
  const now = later(due, 21 * 86_400_000);
  await turns.schedules.tick(now);
  await turns.schedules.tick(now);
  expect(asked).toHaveLength(1);
  expect(one()).toMatchObject({
    lastAt: now.toISOString(),
    nextAt: nextRun(one().when, "Asia/Tokyo", now),
  });
});

test("a paused schedule and one in a deleted space do not run", async () => {
  const paused = add({ paused: true });
  expect(paused.nextAt).toBeNull();
  await turns.schedules.tick(new Date("2100-01-01"));
  turns.schedules.change(space.id, paused.id, { paused: false });
  store.deleteSpace(space.id);
  await turns.schedules.tick(new Date("2100-01-01"));
  expect(asked).toHaveLength(0);
});

test("a run waits while the plan is nearly used up, but not when the user starts it", async () => {
  const { id, nextAt } = add();
  const now = later(nextAt!);
  const resetsAt = later(nextAt!, 3_600_000).toISOString();
  limits = [
    { label: "5 hours", usedPercent: 93, resetsAt },
    { label: "Week, only for Opus", usedPercent: 100, resetsAt: null },
  ] as PlanLimit[];
  await turns.schedules.tick(now);
  expect(asked).toHaveLength(0);
  expect(one().waits).toContain("nearly used up");
  limits = [];
  await turns.schedules.tick(now);
  expect(asked).toHaveLength(0);
  await turns.schedules.tick(later(resetsAt));
  expect(asked).toHaveLength(1);
  expect(one().waits).toBeNull();
  // While it runs, it cannot start twice.
  expect(turns.schedules.run(space.id, id)).toBeFalse();
  asked[0]!.finish();
  await settle();
  limits = [{ label: "5 hours", usedPercent: 99, resetsAt }] as PlanLimit[];
  expect(turns.schedules.run(space.id, id)).toBeTrue();
});

test("a run closes ads that are gone, and leaves applied ones where they are", async () => {
  await tools().save([job("a"), job("b")]);
  const b = store.jobs(space.id).find((j) => j.title === "b")!;
  store.markJobs(space.id, [b.id], { status: "applied" });
  gone.add(job("b").url);
  turns.schedules.run(space.id, add({ skill: JOB_RESEARCH }).id);
  await settle();
  expect(store.jobs(space.id).find((j) => j.title === "a")!.closedAt).toBeNull();
  expect(store.jobs(space.id).find((j) => j.title === "b")).toMatchObject({
    status: "applied",
    closedAt: expect.any(String),
  });
});

test("a run with nothing new stays quiet, and the next one knows what the last one said", async () => {
  const { id } = add();
  turns.schedules.run(space.id, id);
  asked[0]!.finish("Nothing new.");
  await settle();
  expect(asked).toHaveLength(1);
  expect(store.workers(space.id)[0]).toMatchObject({ status: "done", tell: "told" });
  turns.schedules.run(space.id, id);
  await asked[1]!.jobs.save([job("new")]);
  asked[1]!.finish("One new job.");
  await settle();
  expect(asked[2]).toMatchObject({ role: "main" });
  expect(asked[2]!.question).toContain("at most four short sentences");
  turns.schedules.run(space.id, id);
  expect(asked[3]!.question).toContain("The last run reported:\n\nOne new job.");
});

test("the agent sees jobs and schedules, and a worker cannot start more", async () => {
  await tools().save([
    job("api", { gaps: [{ name: "AWS", asks: "", has: null, required: true, learn: true }] }),
  ]);
  const { id } = add();
  expect(tools().list()).toContain("AWS (1)");
  // One that an earlier version saved gets its numbers in the next run.
  expect(tools().list()).toContain("numbers missing");
  expect(tools().outline()).toContain(id);
  const worker = new JobTools(
    store,
    look,
    space.id,
    () => {},
    () => {},
    null,
  );
  expect(() => worker.runNow(id)).toThrow();
  tools().unschedule(id);
  expect(store.schedules(space.id)).toHaveLength(0);
});

test("a repeat can ask anything in the conversation, where nothing gets lost while the user is away", async () => {
  const { id } = daily();
  const file = store.saveSource(space.id, {
    url: "https://example.com/a",
    title: "A",
    kind: "page",
    reason: "Useful",
    labels: [],
    folder: null,
    text: "Box.",
    image: null,
  }).id;
  turns.schedules.run(space.id, id);
  await settle();
  expect(asked[0]).toMatchObject({ role: "main", alone: true, choice: main });
  expect(asked[0]!.question).toContain("Quiz me");
  const agentTools = new Client({ name: "test", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await libraryServer(asked[0]!).instance.connect(far);
  await agentTools.connect(near);
  const said = await agentTools.callTool({ name: "delete_sources", arguments: { ids: [file] } });
  expect(JSON.stringify(said)).toContain("The user is not here");
  expect(store.source(space.id, file)!.here).toBeTrue();
  asked[0]!.finish("Five questions.");
  await settle();
  expect(store.turns(space.id)).toMatchObject([
    { question: "Quiz me", answer: "Five questions.", repeat: { id, title: "Practice" } },
  ]);
  expect(store.workers(space.id)).toHaveLength(0);
});

test("a repeat waits for the answer before it, and starts right after", async () => {
  const { id } = daily();
  turns.ask(space, prompt("Hello"));
  await settle();
  expect(turns.schedules.run(space.id, id)).toBeTrue();
  await turns.schedules.tick();
  await settle();
  expect(asked).toHaveLength(1);
  expect(one().waits).toContain("after the answer before it");
  asked[0]!.finish();
  await settle();
  expect(asked).toHaveLength(2);
  expect(one().waits).toBeNull();
});

test("nothing piles up while the user is away", async () => {
  daily({ when: { every: "week", days: [1, 2, 3, 4, 5, 6, 7], time: "07:00" } });
  await turns.schedules.tick(later(one().nextAt!));
  await settle();
  asked[0]!.finish();
  await settle();
  const due = one().nextAt!;
  await turns.schedules.tick(later(due));
  await settle();
  expect(asked).toHaveLength(1);
  expect(one().waits).toContain("have not seen");
  expect(Date.parse(one().nextAt!)).toBeGreaterThan(Date.parse(due));
  store.setSeen(space.id);
  await turns.schedules.tick(later(one().nextAt!));
  await settle();
  expect(asked).toHaveLength(2);
});

test("a question the agent asked is not closed by a repeat", async () => {
  daily();
  turns.ask(space, prompt("Plan my week"));
  await settle();
  asked[0]!.tools.card({
    kind: "questions",
    questions: [{ text: "How many hours?", options: [{ label: "One" }, { label: "Two" }] }],
  } as never);
  asked[0]!.finish();
  await settle();
  const due = later(one().nextAt!);
  await turns.schedules.tick(new Date());
  // Only what is due waits, and only for a day.
  const { id } = one();
  store.holdSchedule(id, new Date(), "");
  await turns.schedules.tick(new Date());
  await settle();
  expect(asked).toHaveLength(1);
  expect(one().waits).toContain("asked you something");
  await turns.schedules.tick(later(due.toISOString(), 86_400_000));
  await settle();
  expect(asked).toHaveLength(2);
});

test("something for one time runs once and is gone", async () => {
  daily({ when: { every: "once", date: "2099-01-02", time: "08:00" } });
  await turns.schedules.tick(later(one().nextAt!));
  await settle();
  expect(asked).toHaveLength(1);
  expect(store.schedules(space.id)).toHaveLength(0);
  expect(() => daily({ when: { every: "once", date: "2020-01-02", time: "08:00" } })).toThrow(
    "already passed",
  );
});

test("the agent gets each day as it was on the user's own clock, not on the server's", async () => {
  await tools().save([job("api")]);
  const profile = new ProfileTools(store, space.id, () => {});
  store.saveFact(space.id, { topic: "Level", text: "New", everywhere: false });
  // At any moment, one of these two has another date than UTC.
  for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    store.setZone(zone);
    expect(tools().list()).toContain(`found ${store.today()}`);
    expect(profile.factsNow()).toContain(`, ${store.today()})`);
  }
  store.setZone("Asia/Jakarta");
  expect(store.dayOf("2027-01-01T18:30:00.000Z")).toBe("2027-01-02");
});
