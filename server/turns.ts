import type { Space, Step, Turn, TurnStatus } from "../shared/types.ts";
import { type Agent, AgentError, type Ask } from "./agent.ts";
import { LibraryTools } from "./library-tools.ts";
import { ProfileTools } from "./profile-tools.ts";
import type { Reader } from "./reader.ts";
import type { Skills } from "./skills.ts";
import type { Store } from "./store.ts";
import type { Upload } from "./uploads.ts";

type Running = { turn: Turn; abort: AbortController };
/** Words arrive faster than anyone can see, so the page hears about them in small batches. */
const TEXT_PAUSE = 50;

export type Question = Pick<Ask, "question" | "choice" | "skill"> & { attachments: Upload[] };
type Listener = (turn: Turn) => void;

/** Runs one question at a time per space. A turn belongs to the server, so closing the page does not end it. */
export class Turns {
  #running = new Map<string, Running>();
  #listeners = new Map<string, Set<Listener>>();
  #store: Store;
  #agent: Agent;
  #reader: Reader;
  #skills: Skills;

  constructor(store: Store, agent: Agent, reader: Reader, skills: Skills) {
    this.#store = store;
    this.#agent = agent;
    this.#reader = reader;
    this.#skills = skills;
  }

  /** Returns null when the space is still answering. */
  start(space: Space, { question, attachments, choice, skill }: Question): Turn | null {
    if (this.#running.has(space.id)) return null;
    const history = this.#store.turns(space.id);
    const running = {
      turn: this.#store.startTurn(space.id, question, attachments),
      abort: new AbortController(),
    };
    this.#running.set(space.id, running);
    void this.#run(space, running, {
      history,
      attachments: attachments.map((file, i) => ({
        ...file,
        id: running.turn.attachments[i]!.id,
      })),
      choice,
      skill,
    });
    return running.turn;
  }

  stop(spaceId: string) {
    this.#running.get(spaceId)?.abort.abort();
  }

  /** Calls back with the running turn now, then on every change. Returns the way to stop listening. */
  listen(spaceId: string, listener: Listener): () => void {
    const listeners = this.#listeners.get(spaceId) ?? new Set();
    this.#listeners.set(spaceId, listeners.add(listener));
    const running = this.#running.get(spaceId);
    if (running) listener(running.turn);
    return () => listeners.delete(listener);
  }

  async #run(
    space: Space,
    { turn, abort }: Running,
    asked: Pick<Ask, "history" | "attachments" | "choice" | "skill">,
  ) {
    const onStep = (step: Step) => {
      turn.steps.push(step);
      this.#publish(turn);
    };
    if (asked.skill) onStep({ kind: "skill", detail: asked.skill });
    const tools = new LibraryTools(this.#store, this.#reader, space.id, onStep, (card) => {
      const id = this.#store.addCard(turn, card);
      this.#publish(turn);
      return id;
    });
    let waiting: Timer | null = null;
    const onText = (text: string) => {
      turn.answer = text;
      waiting ??= setTimeout(() => {
        waiting = null;
        this.#publish(turn);
      }, TEXT_PAUSE);
    };
    let status: Exclude<TurnStatus, "running">;
    try {
      turn.answer = await this.#agent.ask({
        spaceName: space.name,
        question: turn.question,
        ...asked,
        skills: this.#skills,
        sessionId: this.#store.sessionId(space.id),
        tools,
        profile: new ProfileTools(this.#store, space.id, onStep),
        signal: abort.signal,
        onStep,
        onText,
        onUsage: (usage) => {
          turn.usage = usage;
        },
        onSession: (id) => this.#store.setSessionId(space.id, id),
      });
      status = abort.signal.aborted ? "stopped" : "done";
    } catch (error) {
      status = abort.signal.aborted ? "stopped" : "failed";
      if (status === "failed") {
        turn.error =
          error instanceof AgentError
            ? error.message
            : `Something went wrong. ${error instanceof Error ? error.message : ""}`.trim();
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
    this.#publish(turn);
  }

  #publish(turn: Turn) {
    for (const listener of this.#listeners.get(turn.spaceId) ?? []) listener(turn);
  }
}
