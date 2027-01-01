import type { Store } from "./store.ts";
import type { Said } from "./youtube.ts";

/** How videos are read through the user's PC. */
export type Pc = { connected: () => Promise<boolean>; read: (videoId: string) => Promise<Said> };

const EVERY = 60_000;
/** YouTube turns away who asks for much at once, and a home connection is worth more care than speed. */
const BETWEEN = 20_000;
const REST = 60 * 60_000;
const TRIES = 3;

/** Fetches the transcripts that wait for the PC, one after another, whenever it is connected. */
export class Transcripts {
  readonly #store: Store;
  readonly #pc: Pc;
  readonly #onChange: () => void;
  readonly #between: number;
  readonly #tries = new Map<string, number>();
  #busy = false;
  #restUntil = 0;

  constructor(store: Store, pc: Pc, onChange: () => void, between = BETWEEN) {
    this.#store = store;
    this.#pc = pc;
    this.#onChange = onChange;
    this.#between = between;
  }

  start() {
    this.#store.waitForTranscripts();
    void this.fetch();
    setInterval(() => void this.fetch(), EVERY).unref();
  }

  async fetch() {
    if (this.#busy || Date.now() < this.#restUntil) return;
    this.#busy = true;
    try {
      let first = true;
      for (const { id, videoId } of this.#store.waitingVideos()) {
        if (!first) await Bun.sleep(this.#between);
        first = false;
        if (!(await this.#pc.connected())) return;
        const { text, later } = await this.#pc.read(videoId);
        if (later === "refused") {
          this.#restUntil = Date.now() + REST;
          return;
        }
        // The PC can go to sleep halfway, which says nothing about the video.
        if (later && !(await this.#pc.connected())) return;
        const tries = (this.#tries.get(id) ?? 0) + 1;
        this.#tries.set(id, tries);
        if (later && tries < TRIES) continue;
        this.#store.endWait(id, text);
        this.#onChange();
      }
    } catch (error) {
      console.error("Fetching the waiting transcripts stopped.", error);
    } finally {
      this.#busy = false;
    }
  }
}
