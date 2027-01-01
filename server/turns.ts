import type {
  Choice,
  Space,
  SpaceEvent,
  Step,
  Subject,
  Turn,
  TurnStatus,
} from "../shared/types.ts";
import { type Agent, AgentError, type Ask, LimitError } from "./agent.ts";
import { ClaimTools } from "./claims.ts";
import { JobTools } from "./job-tools.ts";
import { LibraryTools } from "./library-tools.ts";
import { ProfileTools } from "./profile-tools.ts";
import { TableTools } from "./table-tools.ts";
import type { Look, Reader } from "./reader.ts";
import { Schedules } from "./schedules.ts";
import type { Skills } from "./skills.ts";
import type { NewPrompt, Store } from "./store.ts";
import type { Upload } from "./uploads.ts";
import { isLive, reportText, scheduledText, workerChoice, WorkerDesk, Workers } from "./workers.ts";

type Running = { turn: Turn; abort: AbortController };
/** Words arrive faster than anyone can see, so the page hears about them in small batches. */
const TEXT_PAUSE = 50;

type Listener = (event: SpaceEvent) => void;
/** The page says again that it is editing well before this ends, so a closed page never blocks the queue. */
const HOLD = 90_000;

/** Runs one question at a time per space, and the waiting ones after it. A turn belongs to the server, so closing the page does not end it. */
export class Turns {
  readonly workers: Workers;
  readonly schedules: Schedules;
  #running = new Map<string, Running>();
  #held = new Map<string, { id: string; end: Timer }>();
  #listeners = new Map<string, Set<Listener>>();
  #store: Store;
  #agent: Agent;
  #reader: Reader;
  #look: Look;
  #skills: Skills;

  constructor(store: Store, agent: Agent, reader: Reader, look: Look, skills: Skills) {
    this.#store = store;
    this.#agent = agent;
    this.#reader = reader;
    this.#look = look;
    this.#skills = skills;
    this.workers = new Workers(store, agent, reader, look, skills, {
      change: (spaceId) => this.#publishWorkers(spaceId),
      done: (spaceId) => this.#next(spaceId),
      jobs: (spaceId) => this.publishJobs(spaceId),
      tables: (spaceId) => this.publishTables(spaceId),
    });
    this.schedules = new Schedules(
      store,
      agent,
      look,
      this.workers,
      {
        isBusy: (spaceId) => this.#running.has(spaceId),
        start: (schedule, choice) =>
          void this.#start(schedule.spaceId, this.#store.addRepeat(schedule, choice)),
      },
      (spaceId) => this.publishJobs(spaceId),
    );
  }

  /** Starts at once, or waits in line while the space is answering. Returns the turn when it started. */
  ask(space: Space, asked: NewPrompt): Turn | null {
    const { waiting, paused } = this.#store.queue(space.id);
    const busy = this.#running.has(space.id);
    // An old pause must not hold back a new queue. And whoever answers the agent wants to go on.
    if (!waiting.length || (paused === "asked" && !busy)) this.#store.pauseQueue(space.id, null);
    const id = this.#store.addWaiting(space.id, asked);
    if (!busy) return this.#start(space.id, id);
    this.#publishQueue(space.id);
    return null;
  }

  /** Returns false when the prompt already started, so it can no longer change. */
  edit(
    spaceId: string,
    id: string,
    question: string,
    about: Subject[],
    keep: string[],
    more: Upload[],
  ): boolean {
    if (!this.#store.isWaiting(spaceId, id)) return false;
    this.#store.editWaiting(spaceId, id, question, about, keep, more);
    this.hold(spaceId, id, false);
    return true;
  }

  cancel(spaceId: string, id: string, canceled: boolean): boolean {
    if (!this.#store.cancelWaiting(spaceId, id, canceled)) return false;
    this.hold(spaceId, id, false);
    return true;
  }

  /** While the user edits a prompt it does not start, and neither do the ones behind it. */
  hold(spaceId: string, id: string, on: boolean) {
    const held = this.#held.get(spaceId);
    // Another tab may be editing another prompt.
    if (on || held?.id === id) {
      clearTimeout(held?.end);
      this.#held.delete(spaceId);
    }
    if (on)
      this.#held.set(spaceId, { id, end: setTimeout(() => this.hold(spaceId, id, false), HOLD) });
    this.#publishQueue(spaceId);
    this.#next(spaceId);
  }

  /** The other plan takes everything that still waits in this space. */
  handOver(spaceId: string, choice: Choice) {
    this.#store.handOver(spaceId, choice, workerChoice(choice, this.#store.workerSettings()));
    this.#publishWorkers(spaceId);
  }

  goOn(spaceId: string) {
    this.#store.pauseQueue(spaceId, null);
    this.#publishQueue(spaceId);
    this.#next(spaceId);
  }

  /** Tells the user what workers found when that did not work before. One answer covers all of them. */
  tell(spaceId: string) {
    const left = this.#store.workers(spaceId).filter((w) => w.tell === "tap");
    this.#store.setTell(
      left.map((w) => w.id),
      "auto",
    );
    this.#publishWorkers(spaceId);
    this.#next(spaceId, true);
  }

  #next(spaceId: string, asked = false) {
    if (this.#running.has(spaceId)) return;
    if (!this.#store.spaces().some((s) => s.id === spaceId)) return;
    if (this.#report(spaceId, asked)) return;
    const { waiting, paused } = this.#store.queue(spaceId);
    const first = waiting[0];
    // What waits for the user does not hold back what runs by itself.
    if (!first || paused) return this.schedules.look();
    if (this.#held.get(spaceId)?.id === first.id) return;
    this.#start(spaceId, first.id);
  }

  /** Workers that are done go before the waiting prompts, because those may build on what was found. */
  #report(spaceId: string, asked: boolean): boolean {
    const workers = this.#store.workers(spaceId);
    const busy = new Set(workers.filter(isLive).map((w) => w.team));
    const done = workers
      .filter((w) => w.status === "done" && w.tell === "auto")
      // Parts of one piece of work are told together, unless the user wants to hear now.
      .filter((w) => asked || !w.team || !busy.has(w.team))
      .toReversed();
    if (!done.length) return false;
    // A new answer would close questions the user has not answered yet.
    const last = this.#store.turns(spaceId).at(-1);
    if (!asked && last?.status === "done" && last.cards.some((c) => c.kind === "questions"))
      return false;
    const id = this.#store.addReport(spaceId, done);
    this.#store.setTell(
      done.map((w) => w.id),
      "told",
    );
    this.#start(spaceId, id);
    this.#publishWorkers(spaceId);
    return true;
  }

  #start(spaceId: string, id: string): Turn {
    const history = this.#store.turns(spaceId);
    const { turn, skill, choice } = this.#store.startWaiting(spaceId, id);
    const running = { turn, abort: new AbortController() };
    this.#running.set(spaceId, running);
    this.publish(turn);
    this.#publishQueue(spaceId);
    // Its purpose may have changed while the prompt waited.
    void this.#run(this.#store.space(spaceId)!, running, { history, choice, skill });
    return turn;
  }

  stop(spaceId: string) {
    this.#running.get(spaceId)?.abort.abort();
  }

  /** Calls back with the running turn now, then on every change. Returns the way to stop listening. */
  listen(spaceId: string, listener: Listener): () => void {
    const listeners = this.#listeners.get(spaceId) ?? new Set();
    this.#listeners.set(spaceId, listeners.add(listener));
    const running = this.#running.get(spaceId);
    if (running) listener({ turn: running.turn });
    listener({ queue: this.#store.queue(spaceId) });
    listener({ workers: this.#store.workers(spaceId) });
    return () => listeners.delete(listener);
  }

  async #run(
    space: Space,
    { turn, abort }: Running,
    asked: Pick<Ask, "history" | "choice" | "skill">,
  ) {
    const onStep = (step: Step) => {
      turn.steps.push(step);
      this.publish(turn);
    };
    if (asked.skill) onStep({ kind: "skill", detail: asked.skill });
    const tools = new LibraryTools(
      this.#store,
      this.#reader,
      space.id,
      onStep,
      (card) => {
        const id = this.#store.addCard(turn, card);
        this.publish(turn);
        return id;
      },
      (earlier) => this.publish(earlier),
    );
    const claims = new ClaimTools(
      { store: this.#store, look: this.#look, reader: this.#reader, judge: this.#agent.judge },
      { spaceId: space.id, main: asked.choice, signal: abort.signal },
      onStep,
      (all) => {
        this.#store.showClaims(turn, all);
        this.publish(turn);
      },
    );
    let waiting: Timer | null = null;
    const onText = (text: string) => {
      turn.answer = text;
      waiting ??= setTimeout(() => {
        waiting = null;
        this.publish(turn);
      }, TEXT_PAUSE);
    };
    let status: Exclude<TurnStatus, "running">;
    try {
      if (asked.skill && !this.#skills.enabled().includes(asked.skill))
        throw new AgentError(`The skill "${asked.skill}" was turned off. Turn it on to use it.`);
      claims.add(turn.workers.flatMap(({ id }) => this.#store.workerClaims(id)));
      const attachments = await this.#store.uploads(turn);
      abort.signal.throwIfAborted();
      turn.answer = await this.#agent.ask({
        role: "main",
        desk: this.#store.workerSettings().max
          ? new WorkerDesk(this.workers, this.#store, this.#skills, space.id, asked.choice, onStep)
          : null,
        space,
        question: turn.workers.length
          ? reportText(
              turn.workers.map(({ id }) => {
                const { report, ...job } = this.#store.workerJob(id);
                return { ...job, report: report ?? "" };
              }),
              this.#unfinished(turn),
            )
          : turn.repeat
            ? scheduledText(turn.repeat.title, turn.question)
            : turn.question,
        alone: !!turn.repeat,
        attachments,
        about: await Promise.all(
          // The agent judges on its own first. It gets what the user thought from review_work.
          turn.about.filter((s) => s.kind !== "self").map((subject) => tools.point(subject)),
        ),
        ...asked,
        skills: this.#skills,
        ...this.#store.session(space.id),
        tools,
        profile: new ProfileTools(this.#store, space.id, onStep),
        jobs: new JobTools(
          this.#store,
          this.#look,
          space.id,
          onStep,
          () => this.publishJobs(space.id),
          { schedules: this.schedules, main: asked.choice },
        ),
        claims,
        tables: new TableTools(
          this.#store,
          space.id,
          !!turn.repeat,
          onStep,
          () => this.publishTables(space.id),
          (card) => {
            this.#store.showTable(turn, card);
            this.publish(turn);
          },
        ),
        signal: abort.signal,
        onStep,
        onText,
        onUsage: (usage) => {
          turn.usage = usage;
        },
        onSession: (id) => this.#store.setSession(space.id, id),
        onTold: (told) => this.#store.setTold(space.id, told),
        onRead: (read) => this.#store.setRead(space.id, read),
        listen: this.#agent.gemini.listen,
      });
      status = abort.signal.aborted ? "stopped" : "done";
    } catch (error) {
      status = abort.signal.aborted ? "stopped" : "failed";
      if (status === "failed") {
        turn.error =
          error instanceof AgentError
            ? error.message
            : `Something went wrong. ${error instanceof Error ? error.message : ""}`.trim();
        if (error instanceof LimitError) turn.planLimit = { resetsAt: error.resetsAt };
        console.error(error);
      }
    }
    if (waiting) clearTimeout(waiting);
    const finished = Object.assign(turn, {
      status,
      sources: [...tools.shown.values()],
      finishedAt: new Date().toISOString(),
    });
    this.#store.finishTurn(finished);
    this.#running.delete(space.id);
    if (turn.workers.length && status !== "done") {
      this.#store.setTell(
        turn.workers.map((w) => w.id),
        "tap",
      );
      this.#publishWorkers(space.id);
    }
    if (status !== "done") this.#store.pauseQueue(space.id, status);
    else if (
      !this.#store.queue(space.id).paused &&
      turn.cards.some((card) => card.kind === "questions")
    )
      this.#store.pauseQueue(space.id, "asked");
    this.publish(turn);
    this.#publishQueue(space.id);
    this.#next(space.id);
  }

  /** The parts that will not come, of the work this answer tells about. */
  #unfinished({ spaceId, workers: told }: Turn): string[] {
    const all = this.#store.workers(spaceId);
    const teams = new Set(
      all.filter((w) => w.team && told.some((t) => t.id === w.id)).map((w) => w.team),
    );
    return all
      .filter((w) => teams.has(w.team) && (w.status === "failed" || w.status === "stopped"))
      .map((w) => w.title);
  }

  publish(turn: Turn) {
    this.#tell(turn.spaceId, { turn });
  }

  #publishQueue(spaceId: string) {
    this.#tell(spaceId, { queue: this.#store.queue(spaceId) });
  }

  publishJobs(spaceId: string) {
    this.#tell(spaceId, {
      jobs: this.#store.jobs(spaceId),
      schedules: this.#store.schedules(spaceId),
    });
  }

  publishTables(spaceId: string) {
    this.#tell(spaceId, {
      tables: this.#store.tables(spaceId),
      deletedTables: this.#store.deletedTables(spaceId),
    });
  }

  /** To every space, because a source can be in several libraries. */
  publishEverywhere(event: SpaceEvent) {
    for (const spaceId of this.#listeners.keys()) this.#tell(spaceId, event);
  }

  publishPlans(spaceId: string) {
    this.#tell(spaceId, {
      plans: this.#store.plans(spaceId),
      deletedPlans: this.#store.deletedPlans(spaceId),
      stuck: this.#store.stuck(spaceId),
    });
  }

  #publishWorkers(spaceId: string) {
    this.#tell(spaceId, { workers: this.#store.workers(spaceId) });
  }

  #tell(spaceId: string, event: SpaceEvent) {
    for (const listener of this.#listeners.get(spaceId) ?? []) listener(event);
  }
}
