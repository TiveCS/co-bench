import { isOpen, JOB_RESEARCH } from "../shared/jobs.ts";
import { nextRun, type Schedule, type ScheduleInput, titleFor } from "../shared/schedule.ts";
import { type Choice, isGemini, type PlanLimit, type Turn } from "../shared/types.ts";
import type { Agent } from "./agent.ts";
import { Gone, type Look } from "./reader.ts";
import type { Store } from "./store.ts";
import { workerChoice, type Workers } from "./workers.ts";

/** What is left above this is for the user. */
const NEARLY_USED_UP = 90;
const LOOK_AGAIN = 60 * 60_000;
const TICK = 30_000;
/** Enough to notice what closed, without opening hundreds of pages in one go. */
const MOST_CHECKED = 60;
const AT_ONCE = 5;

/** A question from the agent keeps the conversation for this long. Then a repeat may go on top of it. */
const KEEP_QUESTION = 24 * 60 * 60_000;

const WAITS_FOR_CHAT = "It starts after the answer before it.";

/** The conversation of a space, as far as a schedule needs it. */
export type Conversation = {
  isBusy: (spaceId: string) => boolean;
  start: (schedule: Schedule, choice: Choice) => void;
};

/** What the user changes, and what the agent can set besides. */
export type ScheduleChange = Partial<
  ScheduleInput & Pick<Schedule, "skill" | "paused"> & { choice: Choice }
>;

/** Starts what the user wants done at set times, in the conversation or with a worker. */
export class Schedules {
  #store: Store;
  #agent: Agent;
  #look: Look;
  #workers: Workers;
  #conversation: Conversation;
  #onChange: (spaceId: string) => void;
  #ticking = false;

  constructor(
    store: Store,
    agent: Agent,
    look: Look,
    workers: Workers,
    conversation: Conversation,
    onChange: (spaceId: string) => void,
  ) {
    this.#store = store;
    this.#agent = agent;
    this.#look = look;
    this.#workers = workers;
    this.#conversation = conversation;
    this.#onChange = onChange;
  }

  /** Returns the way to stop. A run that was missed while Co-Bench was off starts now, once. */
  start(): () => void {
    const timer = setInterval(() => this.look(), TICK);
    timer.unref();
    this.look();
    return () => clearInterval(timer);
  }

  /** Starts what is due, such as after an answer that something waited for. */
  look() {
    void this.tick().catch((error) => console.error(error));
  }

  async tick(now = new Date()) {
    // Asking for the limits can take longer than the time between two ticks.
    if (this.#ticking) return;
    this.#ticking = true;
    try {
      for (const { schedule, main } of this.#store.dueSchedules(now)) {
        const later = this.#notYet(schedule, now);
        if (later) {
          if ("skip" in later) this.#store.skipSchedule(schedule.id, later.skip, later.why);
          else this.#store.holdSchedule(schedule.id, later.until, later.why);
          // It is looked at every half minute, and the page needs to hear it only once.
          if (schedule.waits !== later.why) this.#onChange(schedule.spaceId);
          continue;
        }
        const full = await this.#fullLimit(schedule, main);
        if (full) {
          const reset = full.resetsAt ? new Date(full.resetsAt).getTime() : 0;
          const again = Math.max(now.getTime() + 60_000, reset || now.getTime() + LOOK_AGAIN);
          this.#store.holdSchedule(schedule.id, new Date(again), full.why);
          this.#onChange(schedule.spaceId);
        } else this.run(schedule.spaceId, schedule.id, now);
      }
    } finally {
      this.#ticking = false;
    }
  }

  /** Why it does not start now, and either until when it waits or when the next one comes instead. */
  #notYet(
    { id, spaceId, when, zone, background }: Schedule,
    now: Date,
  ): { why: string; until: Date } | { why: string; skip: string | null } | null {
    if (background)
      return this.#isRunning(spaceId, id)
        ? {
            why: "The run before it is not done yet.",
            until: new Date(now.getTime() + LOOK_AGAIN),
          }
        : null;
    if (this.#conversation.isBusy(spaceId)) return { why: WAITS_FOR_CHAT, until: now };
    // Nobody reads five mornings at once, and each costs part of the plan.
    if (this.#store.unseen(spaceId).some((r) => r.id === id))
      return {
        why: "The last one was left out, because you have not seen the one before it.",
        skip: nextRun(when, zone, now),
      };
    const last = this.#store.turns(spaceId).at(-1);
    return last && asksUser(last) && Date.parse(last.finishedAt!) > now.getTime() - KEEP_QUESTION
      ? { why: "The agent asked you something first. Answer that, or skip it.", until: now }
      : null;
  }

  #isRunning(spaceId: string, id: string) {
    return this.#store
      .workers(spaceId)
      .some((w) => w.schedule === id && (w.status === "waiting" || w.status === "running"));
  }

  /** Returns false when its last run is still going. In a busy conversation, it starts right after. */
  run(spaceId: string, id: string, now = new Date()): boolean {
    const found = this.#store.schedule(spaceId, id);
    if (!found) return false;
    const { schedule, main } = found;
    const { title, brief, skill, when, zone, paused, background } = schedule;
    if (background && this.#isRunning(spaceId, id)) return false;
    if (!background && this.#conversation.isBusy(spaceId)) {
      this.#store.holdSchedule(id, now, WAITS_FOR_CHAT);
      this.#onChange(spaceId);
      return true;
    }
    const next = paused ? null : nextRun(when, zone, now);
    if (!paused && next === null) this.#store.removeSchedule(spaceId, id);
    else this.#store.ranSchedule(id, now, next);
    if (background) {
      const choice = workerChoice(main, this.#store.workerSettings());
      this.#workers.add(spaceId, { title, brief, skill, schedule: id }, choice, main);
    } else this.#conversation.start(schedule, main);
    this.#onChange(spaceId);
    if (skill === JOB_RESEARCH)
      void this.#closeGone(spaceId).catch((error) => console.error(error));
    return true;
  }

  add(spaceId: string, { choice, ...input }: ScheduleInput & ScheduleChange & { choice: Choice }) {
    return this.#save(spaceId, { skill: null, paused: false, ...input }, choice);
  }

  /** Returns null when there is none with that id. */
  change(spaceId: string, id: string, { choice, ...change }: ScheduleChange): Schedule | null {
    const found = this.#store.schedule(spaceId, id);
    return found && this.#save(spaceId, { ...found.schedule, ...change }, choice ?? found.main);
  }

  #save(
    spaceId: string,
    input: ScheduleInput & Pick<Schedule, "skill" | "paused"> & { id?: string },
    main: Choice,
  ): Schedule {
    const when =
      input.when.every === "week"
        ? { ...input.when, days: [...new Set(input.when.days)].toSorted((a, b) => a - b) }
        : input.when;
    const zone = this.#store.zone();
    const nextAt = input.paused ? null : nextRun(when, zone, new Date());
    if (!input.paused && !nextAt) throw new Error("That time has already passed.");
    const title = titleFor(input);
    const id = this.#store.saveSchedule(spaceId, { ...input, title, when, zone, nextAt }, main);
    this.#onChange(spaceId);
    return this.#store.schedule(spaceId, id)!.schedule;
  }

  remove(spaceId: string, id: string): boolean {
    const removed = this.#store.removeSchedule(spaceId, id);
    this.#onChange(spaceId);
    return removed;
  }

  async #fullLimit(
    { background }: Schedule,
    main: Choice,
  ): Promise<{ why: string; resetsAt: string | null } | null> {
    const { model } = background ? workerChoice(main, this.#store.workerSettings()) : main;
    const google = isGemini(model);
    let limits: PlanLimit[] | null;
    if (google) limits = await this.#agent.gemini.limits().catch(() => null);
    else {
      const login = await this.#agent.login();
      if (!login.ok) return { why: login.reason, resetsAt: null };
      // The others count for one model only.
      limits =
        login.account.limits?.filter((l) => l.label === "5 hours" || l.label === "Week") ?? null;
    }
    const full = (limits ?? [])
      .filter((l) => l.usedPercent >= NEARLY_USED_UP)
      .toSorted((a, b) => (b.resetsAt ?? "").localeCompare(a.resetsAt ?? ""))[0];
    return (
      (full && {
        why: `Your ${google ? "Gemini" : "Claude"} limit is nearly used up.`,
        resetsAt: full.resetsAt,
      }) ??
      null
    );
  }

  /** Costs no tokens, because only the address is asked. */
  async #closeGone(spaceId: string) {
    const jobs = this.#store
      .jobs(spaceId)
      .filter((j) => isOpen(j) && j.status !== "no")
      .slice(0, MOST_CHECKED);
    const gone: string[] = [];
    for (let i = 0; i < jobs.length; i += AT_ONCE)
      await Promise.all(
        jobs.slice(i, i + AT_ONCE).map((job) =>
          this.#look(job.url).catch((error) => {
            if (error instanceof Gone) gone.push(job.id);
          }),
        ),
      );
    if (!gone.length) return;
    this.#store.markJobs(spaceId, gone, { closed: true });
    this.#onChange(spaceId);
  }
}

/** A new answer would close these questions. Those of a schedule make way for the next run. */
const asksUser = ({ status, cards, repeat }: Turn) =>
  status === "done" && !repeat && cards.some((c) => c.kind === "questions");
