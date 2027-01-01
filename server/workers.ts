import {
  type AnswerUsage,
  type Choice,
  isGemini,
  MODEL_JOBS,
  type Space,
  type Step,
  type Worker,
  type WorkerSettings,
} from "../shared/types.ts";
import { type Agent, AgentError } from "./agent.ts";
import { ClaimTools } from "./claims.ts";
import { JobTools } from "./job-tools.ts";
import { LibraryTools } from "./library-tools.ts";
import { ProfileTools } from "./profile-tools.ts";
import { TableTools } from "./table-tools.ts";
import type { Look, Reader } from "./reader.ts";
import type { Skills } from "./skills.ts";
import type { Store } from "./store.ts";

export type Job = {
  title: string;
  brief: string;
  skill: string | null;
  /** The schedule that starts it. */
  schedule?: string | null;
  /** The same for every worker whose results belong in one answer. */
  team?: string | null;
};
export type WorkerModel = keyof typeof MODEL_JOBS;

/**
 * A worker runs on the plan that answers the chat. A Claude model never runs while Gemini answers, because then the
 * Claude plan may be used up. A Gemini model the user set for workers always does.
 */
export function workerChoice(
  main: Choice,
  { model, effort }: WorkerSettings,
  named?: WorkerModel,
): Choice {
  if (isGemini(main.model))
    return isGemini(model) ? { model, effort } : { model: main.model, effort: "medium" };
  const pick = named ?? (model ? null : "sonnet");
  // Haiku takes no effort.
  return pick ? { model: pick, effort: pick === "haiku" ? null : "medium" } : { model, effort };
}

/** Runs jobs beside the conversations, a few at a time for the whole program, to spare the plan. */
export class Workers {
  #running = new Map<string, AbortController>();
  #store: Store;
  #agent: Agent;
  #reader: Reader;
  #skills: Skills;
  #onChange: (spaceId: string) => void;
  #onDone: (spaceId: string) => void;
  #onJobs: (spaceId: string) => void;
  #onTables: (spaceId: string) => void;
  #look: Look;

  constructor(
    store: Store,
    agent: Agent,
    reader: Reader,
    look: Look,
    skills: Skills,
    on: Record<"change" | "done" | "jobs" | "tables", (spaceId: string) => void>,
  ) {
    this.#store = store;
    this.#agent = agent;
    this.#reader = reader;
    this.#skills = skills;
    this.#onChange = on.change;
    this.#onDone = on.done;
    this.#onJobs = on.jobs;
    this.#onTables = on.tables;
    this.#look = look;
  }

  /** `main` is what the conversation runs on. The result is told with it. */
  add(spaceId: string, job: Job, choice: Choice, main: Choice): Worker {
    const worker = this.#store.addWorker(spaceId, job, choice, main);
    this.#onChange(spaceId);
    this.next();
    return worker;
  }

  /** Starts what waits, up to the maximum. With workers turned off, what was already handed over still gets its turn. */
  next() {
    const max = Math.max(1, this.#store.workerSettings().max);
    while (this.#running.size < max) {
      const worker = this.#store.nextWorker();
      if (!worker) return;
      const abort = new AbortController();
      this.#running.set(worker.id, abort);
      void this.#run(worker, abort);
    }
  }

  /** Returns false when it is not waiting or running anymore. What it saved stays. */
  stop(spaceId: string, id: string): boolean {
    const worker = this.#store.worker(spaceId, id);
    const running = this.#running.get(id);
    if (running) running.abort();
    else if (worker?.status === "waiting") {
      this.#store.finishWorker({ ...worker, status: "stopped" }, null);
      this.#onChange(spaceId);
      // The other parts may have waited only for this one.
      this.#onDone(spaceId);
    } else return false;
    return true;
  }

  stopAll(spaceId: string) {
    for (const { id } of this.#store.workers(spaceId)) this.stop(spaceId, id);
  }

  /** The same job from the start. It finds in the library what was saved the first time. */
  retry(spaceId: string, id: string): boolean {
    if (!this.#store.restartWorker(spaceId, id)) return false;
    this.#onChange(spaceId);
    this.next();
    return true;
  }

  async #run(worker: Worker, abort: AbortController) {
    const { spaceId } = worker;
    this.#store.beginWorker(worker);
    this.#onChange(spaceId);
    const { brief, skill, schedule, choice } = this.#store.workerJob(worker.id);
    const onStep = (step: Step) => {
      worker.steps.push(step);
      this.#store.saveWorkerSteps(worker);
      this.#onChange(spaceId);
    };
    const tools = new LibraryTools(this.#store, this.#reader, spaceId, onStep);
    const jobs = new JobTools(
      this.#store,
      this.#look,
      spaceId,
      onStep,
      () => this.#onJobs(spaceId),
      null,
    );
    const claims = new ClaimTools(
      { store: this.#store, look: this.#look, reader: this.#reader, judge: this.#agent.judge },
      { spaceId, main: choice, signal: abort.signal },
      onStep,
      (all) => this.#store.setWorkerClaims(worker.id, all),
    );
    const tables = new TableTools(this.#store, spaceId, true, onStep, () =>
      this.#onTables(spaceId),
    );
    let report: string | null = null;
    try {
      report = await this.#agent.ask({
        role: "worker",
        space: this.#store.space(spaceId) as Space,
        question: schedule
          ? sinceLastTime(brief, this.#store.lastReport(schedule, NOTHING_NEW))
          : brief,
        alone: true,
        attachments: [],
        about: [],
        skill: skill && this.#skills.enabled().includes(skill) ? skill : null,
        skills: this.#skills,
        choice,
        history: [],
        sessionId: null,
        told: {},
        read: null,
        listen: null,
        tools,
        profile: new ProfileTools(this.#store, spaceId, onStep),
        jobs,
        claims,
        tables,
        desk: null,
        signal: abort.signal,
        onStep,
        onText: () => {},
        onUsage: (usage: AnswerUsage) => {
          worker.usage = usage;
        },
        onSession: () => {},
        onTold: () => {},
        onRead: () => {},
      });
      worker.status = abort.signal.aborted ? "stopped" : "done";
    } catch (error) {
      worker.status = abort.signal.aborted ? "stopped" : "failed";
      if (worker.status === "failed") {
        worker.error =
          error instanceof AgentError
            ? error.message
            : `Something went wrong. ${error instanceof Error ? error.message : ""}`.trim();
        console.error(error);
      }
    }
    worker.finishedAt = new Date().toISOString();
    const saved = [...tools.shown.values()].map((s) => `- "${s.title}", id ${s.id}`).join("\n");
    this.#store.finishWorker(
      worker,
      report === null ? null : saved ? `${report}\n\nSaved in the library:\n${saved}` : report,
    );
    // Nobody wants to read every week that there is nothing new, and telling it costs an answer.
    if (worker.schedule && report?.trim().startsWith(NOTHING_NEW))
      this.#store.setTell([worker.id], "told");
    this.#running.delete(worker.id);
    this.#onChange(spaceId);
    this.next();
    this.#onDone(spaceId);
  }
}

/** What the agent of a conversation can do with workers during one answer. */
export class WorkerDesk {
  #workers: Workers;
  #store: Store;
  #skills: Skills;
  #spaceId: string;
  #main: Choice;
  #onStep: (step: Step) => void;

  constructor(
    workers: Workers,
    store: Store,
    skills: Skills,
    spaceId: string,
    main: Choice,
    onStep: (step: Step) => void,
  ) {
    this.#workers = workers;
    this.#store = store;
    this.#skills = skills;
    this.#spaceId = spaceId;
    this.#main = main;
    this.#onStep = onStep;
  }

  /** The model the user set for every worker, or null when the agent suggests one for each job. */
  get fixedModel(): string | null {
    return this.#store.workerSettings().model;
  }

  start({ model, ...job }: Job & { model?: WorkerModel }): string {
    const settings = this.#store.workerSettings();
    if (!settings.max)
      throw new Error("The user turned workers off. Do the job yourself, in this answer.");
    if (job.skill && !this.#skills.enabled().includes(job.skill))
      throw new Error(`There is no skill "${job.skill}" that is turned on.`);
    if (job.skill === WIDE)
      throw new Error(
        `"${WIDE}" is for you. Split the topic, and start one worker for each part with the skill "deep-research" and the same team.`,
      );
    const twin = this.#store
      .workers(this.#spaceId)
      .find((w) => isLive(w) && w.title.toLowerCase().trim() === job.title.toLowerCase().trim());
    if (twin) throw new Error(`A worker already does "${twin.title}". Wait for its report.`);
    const choice = workerChoice(this.#main, settings, model);
    this.#onStep({ kind: "worker", detail: job.title });
    const { id } = this.#workers.add(this.#spaceId, job, choice, this.#main);
    const waits = this.#store.worker(this.#spaceId, id)?.status === "waiting";
    return `${waits ? "It waits in line and starts by itself" : "Started"}, with id ${id}. The user sees it above the prompt box. You get its report in a new message when ${job.team ? `everyone in the team "${job.team}"` : "it"} is done, so do not wait for it and do not guess what comes out.`;
  }

  stop(id: string): string {
    if (!this.#workers.stop(this.#spaceId, id))
      throw new Error("No worker with that id is waiting or running.");
    return "Stopped. What it saved is still in the library.";
  }

  /** The ones that matter for this answer, in a few lines. */
  outline(): string {
    return this.#store
      .workers(this.#spaceId)
      .filter((w) => isLive(w) || w.tell !== "told")
      .map((w) => {
        const state =
          w.status === "done"
            ? "done, and you get its report in a later message"
            : (w.error ?? w.status);
        return `- "${w.title}", id ${w.id}: ${state}`;
      })
      .join("\n");
  }
}

/** The skill that splits one topic over several workers. */
const WIDE = "wide-research";

export const isLive = (w: Worker) => w.status === "waiting" || w.status === "running";

const NOTHING_NEW = "Nothing new.";

/** What a worker reads when a schedule starts it. */
const sinceLastTime = (brief: string, last: string | null) =>
  [
    brief,
    "This job runs by itself at the times the user set.",
    ...(last ? [`The last run reported:\n\n${last.slice(0, MAX_LAST_REPORT)}`] : []),
    `Report what is new or different since then. When there is nothing the user would want to hear, make the whole report "${NOTHING_NEW}"`,
  ].join("\n\n");
const MAX_LAST_REPORT = 6_000;

/** What the agent reads when a schedule asks it something in the conversation. */
export const scheduledText = (title: string, brief: string) =>
  `This message is from Co-Bench, not from the user. It is time for "${title}", which the user set to run by itself:\n\n${brief}\n\nDo it now, as if they had just asked. They may read it only later, so finish what you can without them, and do not ask whether to begin. Build on how the last time went, and do not repeat it. Nothing can be deleted while they are away. When something should be, suggest it.`;

/** What the agent reads when workers are done. Only the program writes this, so it never looks like the user's words. */
/** `unfinished` names the parts of the same work that failed or were stopped. */
export const reportText = (jobs: (Job & { report: string })[], unfinished: string[] = []) =>
  [
    "This message is from Co-Bench, not from the user. A job you handed to a worker is done:",
    ...jobs.map((j) => `## ${j.title}\n\nYou asked for: ${j.brief}\n\nIts report:\n\n${j.report}`),
    ...(jobs.every((j) => j.schedule)
      ? [
          "The user set this to run by itself, and did not ask for it just now. Tell them in at most four short sentences what came out: what is new since the last time, and for finds the best one to three with the reason each fits them. Vacancies are on the Jobs page already, so do not list them. Do not open pages again unless something looks wrong. Do not talk about workers or reports.",
        ]
      : [
          ...(jobs.some((j) => j.team)
            ? [
                "These are parts of one piece of work, so give one result and not one for each part. Say where parts disagree and why, drop what is there twice, and close a gap between them with a search of your own. For research, write all of it up as one note with save_note, in the order the user needs it and with a link after each claim, and keep only what answers their question.",
              ]
            : []),
          ...(unfinished.length
            ? [
                `These parts were not finished, so say what the result leaves open: ${unfinished.join(", ")}.`,
              ]
            : []),
          "Check the report before you pass it on. For research, open the sources that carry the main points, and look for gaps, weak sources and claims without one. What the worker held against its page is under your answer already, for the user to open. Any other claim you add needs check_claims too. For something it made or changed, look at the result itself. Then tell the user the result, as the answer to what they wanted: the conclusion first, what it means for them, and how sure you are. Show the best sources with show_sources, also a note it wrote for them. If it falls short, say what is missing. If this was one part of something bigger, such as a roadmap, go on with that now. Do not talk about workers or reports, only about the result.",
        ]),
  ].join("\n\n");
