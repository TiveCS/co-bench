import {
  FIT_TEXT,
  gapsOf,
  isOpen,
  jobKey,
  lacksNumbers,
  JOB_STATUS_TEXT,
  type JobInput,
  type JobStatus,
  type Vacancy,
} from "../shared/jobs.ts";
import { type Schedule, type ScheduleInput, whenText } from "../shared/schedule.ts";
import type { Choice, Step } from "../shared/types.ts";
import { Gone, type Look } from "./reader.ts";
import type { Schedules } from "./schedules.ts";
import type { Store } from "./store.ts";

/** Its user agreement forbids programs, and it shows them nothing. */
const CLOSED_SITE = /(^|\.)linkedin\.com$/i;
/** More would fill the conversation. */
const LISTED = 150;

const line = (j: Vacancy, found: string) =>
  [
    j.id,
    `${j.title}, ${j.company}`,
    j.place,
    FIT_TEXT[j.fit],
    j.status !== "new" && JOB_STATUS_TEXT[j.status],
    j.note && `because: ${j.note}`,
    !isOpen(j) && "closed",
    isOpen(j) && j.status !== "no" && lacksNumbers(j) && "numbers missing",
    `found ${found}`,
    j.url,
  ]
    .filter(Boolean)
    .join(" | ");

/** What the agent can do with vacancies and with research that repeats, during one turn. */
export class JobTools {
  /** How many were not known before. */
  added = 0;
  #store: Store;
  #look: Look;
  #spaceId: string;
  #onStep: (step: Step) => void;
  #onChange: () => void;
  #plan: { schedules: Schedules; main: Choice } | null;

  constructor(
    store: Store,
    look: Look,
    spaceId: string,
    onStep: (step: Step) => void,
    onChange: () => void,
    /** Null for a worker, which must not start more work. */
    plan: { schedules: Schedules; main: Choice } | null,
  ) {
    this.#store = store;
    this.#look = look;
    this.#spaceId = spaceId;
    this.#onStep = onStep;
    this.#onChange = onChange;
    this.#plan = plan;
  }

  /** On the user's clock, because the server can be in another part of the world. */
  today(): string {
    return new Date().toLocaleDateString("en-US", {
      timeZone: this.#store.zone(),
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  /** The day and the time of day, for the conversation. */
  now(): string {
    return `${this.today().slice(0, 4)} ${this.#store.localTime(new Date().toISOString())}, the user's own time`;
  }

  list(): string {
    const jobs = this.#store.jobs(this.#spaceId);
    if (!jobs.length) return "No jobs are saved yet.";
    const gaps = gapsOf(jobs).map((g) => `${g.name} (${g.jobs})`);
    return [
      "id | job | where | fit | what the user decided | page",
      ...jobs.slice(0, LISTED).map((j) => line(j, this.#store.dayOf(j.foundAt))),
      ...(jobs.length > LISTED ? [`${jobs.length - LISTED} older ones are left out.`] : []),
      `Names of gaps so far, with how many jobs have them: ${gaps.join(", ") || "none"}`,
    ].join("\n");
  }

  /** Opens each new page itself, because a vacancy that does not exist costs the user an application. */
  async save(jobs: JobInput[]): Promise<string> {
    const said = await Promise.all(
      jobs.map(async (job) => {
        const name = `"${job.title}", ${job.company}`;
        if (CLOSED_SITE.test(new URL(job.url).hostname))
          return `Not saved: ${name}. LinkedIn does not allow programs. Find it on the company's own site.`;
        // They would overwrite each other.
        if (jobs.some((j) => j.title !== job.title && jobKey(j.url) === jobKey(job.url)))
          return `Not saved: ${name}. Another job has the same address. Give the page of this one job.`;
        const known = this.#store.findJob(this.#spaceId, job);
        let checked = known?.checked ?? false;
        let doubt = "";
        if (!checked) {
          try {
            const text = (await this.#look(job.url))?.toLowerCase();
            checked =
              !!text && [job.title, job.company].some((n) => text.includes(n.toLowerCase()));
            if (!checked)
              doubt = "Its page does not name this job, so it is marked as not checked.";
          } catch (error) {
            if (error instanceof Gone)
              return `Not saved: ${name}. There is no page at that address.`;
            doubt = "Its page could not be opened, so it is marked as not checked.";
          }
        }
        const { id, isNew } = this.#store.saveJob(this.#spaceId, job, checked);
        if (isNew) this.added++;
        return `${isNew ? "New" : "Updated"}: ${name}, id ${id}. ${doubt}`.trim();
      }),
    );
    this.#onStep({ kind: "jobs", detail: jobs.map((j) => j.company).join(", ") });
    this.#onChange();
    return said.join("\n");
  }

  mark(ids: string[], change: { status?: JobStatus; note?: string; closed?: boolean }): string {
    const changed = this.#store.markJobs(this.#spaceId, ids, change);
    this.#onChange();
    return changed ? `Changed ${changed}.` : "No saved job has that id.";
  }

  schedule({
    id,
    ...input
  }: ScheduleInput & Pick<Schedule, "skill" | "paused"> & { id?: string }): string {
    const { schedules, main } = this.#repeating();
    const saved = id
      ? schedules.change(this.#spaceId, id, { ...input, choice: main })
      : schedules.add(this.#spaceId, { ...input, choice: main });
    if (!saved) throw new Error("There is no schedule with that id.");
    this.#onStep({ kind: "schedule", detail: `${saved.title}, ${whenText(saved.when)}` });
    return `${id ? "Changed" : "Set"}, with id ${saved.id}. ${whenText(saved.when)}, ${saved.zone} time. ${saved.nextAt ? `It runs next on ${this.#store.localTime(saved.nextAt)}.` : "It is paused."} Offer to run it now when the user wants a result today.`;
  }

  runNow(id: string): string {
    if (!this.#repeating().schedules.run(this.#spaceId, id))
      throw new Error("It is running already, or there is no schedule with that id.");
    return "It starts now, or right after this answer. You get to it in a later message, so do not guess what comes out.";
  }

  unschedule(id: string): string {
    if (!this.#repeating().schedules.remove(this.#spaceId, id))
      throw new Error("There is no schedule with that id.");
    return "Deleted. What it made or found is still there.";
  }

  /** In a few lines, for the start of a message. */
  outline(): string {
    const jobs = this.#store.jobs(this.#spaceId);
    const count = (status: JobStatus) => jobs.filter((j) => j.status === status).length;
    return [
      ...(jobs.length
        ? [
            `- ${jobs.length} jobs on the Jobs page: ${count("interested")} interested, ${count("applied")} applied, ${count("no")} not for them. Call list_jobs to see them.`,
          ]
        : []),
      ...this.#store
        .schedules(this.#spaceId)
        .map(
          (s) =>
            `- Runs by itself: "${s.title}", id ${s.id}, ${whenText(s.when)}, ${s.zone} time, ${s.background ? "by a worker" : "in this conversation"}${s.paused ? ", paused" : ""}`,
        ),
    ].join("\n");
  }

  #repeating() {
    if (!this.#plan) throw new Error("A worker cannot change schedules.");
    return this.#plan;
  }
}
