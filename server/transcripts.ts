import type { PcStatus, Source, SpaceEvent, TranscriptLanguage } from "../shared/types.ts";
import type { Reader } from "./reader.ts";
import { type Store, youtubeId } from "./store.ts";
import type { Said } from "./youtube.ts";

/** How videos are read through the user's PC. */
export type Pc = { connected: () => Promise<boolean>; read: (videoId: string) => Promise<Said> };

const EVERY = 60_000;
/** YouTube turns away who asks for much at once, and a home connection is worth more care than speed. */
const BETWEEN = 20_000;
const REST = 60 * 60_000;
const TRIES = 3;

/** Fetches a transcript once more and puts it in the place of the old one, which stays when nothing came. Returns why not. */
export async function fetchAgain(
  store: Store,
  reader: Reader,
  source: Source,
  language: TranscriptLanguage,
): Promise<string | null> {
  if (!source.url || !youtubeId(new URL(source.url)))
    return "Only a YouTube video has a transcript to fetch.";
  try {
    const { text, missing } = await reader(source.url, language);
    if (!text) return missing ?? "There was no transcript.";
    store.setTranscript(source.id, text);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "The transcript could not be fetched.";
  }
}

/** Fetches the transcripts that wait for the PC, one after another, whenever it is connected. */
export class Transcripts {
  readonly #store: Store;
  readonly #pc: Pc;
  readonly #tell: (event: SpaceEvent) => void;
  readonly #between: number;
  readonly #tries = new Map<string, number>();
  #busy = false;
  #restUntil = 0;
  #now: Pick<PcStatus, "state" | "seenAt" | "problem"> = {
    state: "checking",
    seenAt: null,
    problem: null,
  };

  constructor(store: Store, pc: Pc, tell: (event: SpaceEvent) => void, between = BETWEEN) {
    this.#store = store;
    this.#pc = pc;
    this.#tell = tell;
    this.#between = between;
  }

  start() {
    this.#store.waitForTranscripts();
    void this.fetch();
    setInterval(() => void this.fetch(), EVERY).unref();
  }

  status(): PcStatus {
    return {
      ...this.#now,
      waiting: this.#store.waitingVideos().length,
      nextAt: this.#now.state === "resting" ? new Date(this.#restUntil).toISOString() : null,
    };
  }

  /** The user does not want to wait for the next round. */
  tryNow() {
    this.#restUntil = 0;
    if (this.#busy) return;
    this.#set({ state: "checking" });
    void this.fetch();
  }

  async fetch() {
    if (this.#busy || Date.now() < this.#restUntil) return;
    this.#busy = true;
    try {
      this.#set(await this.#round());
    } catch (error) {
      console.error("Fetching the waiting transcripts stopped.", error);
      this.#set({ state: "failed", problem: "Something broke in Co-Bench. Its log says what." });
    } finally {
      this.#busy = false;
    }
  }

  /** Goes through the waiting videos once, and says how it ended. */
  async #round(): Promise<Partial<typeof this.#now>> {
    let problem: string | null = null;
    for (const [i, { id, videoId }] of this.#store.waitingVideos().entries()) {
      if (i) await Bun.sleep(this.#between);
      if (!(await this.#connected())) return { state: "away" };
      this.#set({ state: "fetching" });
      const { text, later, missing } = await this.#pc.read(videoId);
      if (later === "refused") {
        this.#restUntil = Date.now() + REST;
        return { state: "resting" };
      }
      // The PC can go to sleep halfway, which says nothing about the video.
      if (later && !(await this.#connected())) return { state: "away" };
      if (later) problem = missing ?? null;
      const tries = (this.#tries.get(id) ?? 0) + 1;
      this.#tries.set(id, tries);
      if (later && tries < TRIES) continue;
      this.#store.endWait(id, text);
      this.#tell({ library: true });
    }
    return { state: this.#store.waitingVideos().length ? "failed" : "idle", problem };
  }

  async #connected() {
    const on = await this.#pc.connected();
    if (on) this.#now.seenAt = new Date().toISOString();
    return on;
  }

  #set(change: Partial<typeof this.#now>) {
    this.#now = { ...this.#now, ...change };
    this.#tell({ pc: this.status() });
  }
}
