import { isOpen } from "../shared/jobs.ts";
import { nextRun, type Schedule, type When } from "../shared/schedule.ts";
import { type Choice, isGemini, type PlanLimit } from "../shared/types.ts";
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

/** Starts research at the times the user set. Each run is a worker, so it waits in line like any other. */
export class Schedules {
  #store: Store;
  #agent: Agent;
  #look: Look;
  #workers: Workers;
  #onChange: (spaceId: string) => void;
  #ticking = false;

  constructor(
    store: Store,
    agent: Agent,
    look: Look,
    workers: Workers,
    onChange: (spaceId: string) => void,
  ) {
    this.#store = store;
    this.#agent = agent;
    this.#look = look;
    this.#workers = workers;
    this.#onChange = onChange;
  }

  /** Returns the way to stop. A run that was missed while Co-Bench was off starts now, once. */
  start(): () => void {
    const tick = () => void this.tick().catch((error) => console.error(error));
    const timer = setInterval(tick, TICK);
    timer.unref();
    tick();
    return () => clearInterval(timer);
  }

  async tick(now = new Date()) {
    // Asking for the limits can take longer than the time between two ticks.
    if (this.#ticking) return;
    this.#ticking = true;
    try {
      for (const { schedule, main } of this.#store.dueSchedules(now)) {
        const full = await this.#fullLimit(main);
        if (full) {
          const reset = full.resetsAt ? new Date(full.resetsAt).getTime() : 0;
          const again = Math.max(now.getTime() + 60_000, reset || now.getTime() + LOOK_AGAIN);
          this.#store.holdSchedule(schedule.id, new Date(again), full.why);
          this.#onChange(schedule.spaceId);
        } else if (!this.run(schedule.spaceId, schedule.id, now)) {
          this.#store.holdSchedule(
            schedule.id,
            new Date(now.getTime() + LOOK_AGAIN),
            "The run before it is not done yet.",
          );
          this.#onChange(schedule.spaceId);
        }
      }
    } finally {
      this.#ticking = false;
    }
  }

  /** Returns false when its last run is still going. */
  run(spaceId: string, id: string, now = new Date()): boolean {
    const found = this.#store.schedule(spaceId, id);
    if (!found) return false;
    const { schedule, main } = found;
    const busy = this.#store
      .workers(spaceId)
      .some((w) => w.schedule === id && (w.status === "waiting" || w.status === "running"));
    if (busy) return false;
    this.#store.ranSchedule(
      id,
      now,
      schedule.paused ? null : nextRun(schedule, schedule.zone, now),
    );
    const { title, brief, skill } = schedule;
    const choice = workerChoice(main, this.#store.workerSettings());
    this.#workers.add(spaceId, { title, brief, skill, schedule: id }, choice, main);
    this.#onChange(spaceId);
    void this.#closeGone(spaceId).catch((error) => console.error(error));
    return true;
  }

  save(
    spaceId: string,
    input: When & Pick<Schedule, "title" | "brief" | "skill" | "paused"> & { id?: string },
    main: Choice,
  ): Schedule {
    if (input.id && !this.#store.schedule(spaceId, input.id))
      throw new Error("There is no schedule with that id.");
    const days = [...new Set(input.days)].toSorted((a, b) => a - b);
    const zone = this.#store.zone();
    const nextAt = input.paused ? null : nextRun(input, zone, new Date());
    const id = this.#store.saveSchedule(spaceId, { ...input, days, zone, nextAt }, main);
    this.#onChange(spaceId);
    return this.#store.schedule(spaceId, id)!.schedule;
  }

  /** What the user changes on the page. */
  change(spaceId: string, id: string, change: Partial<When & { paused: boolean }>): boolean {
    const found = this.#store.schedule(spaceId, id);
    if (!found) return false;
    this.save(spaceId, { ...found.schedule, ...change }, found.main);
    return true;
  }

  remove(spaceId: string, id: string): boolean {
    const removed = this.#store.removeSchedule(spaceId, id);
    this.#onChange(spaceId);
    return removed;
  }

  async #fullLimit(main: Choice): Promise<{ why: string; resetsAt: string | null } | null> {
    const google = isGemini(workerChoice(main, this.#store.workerSettings()).model);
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
