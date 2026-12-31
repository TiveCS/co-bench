import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { StorageStatus } from "../shared/types.ts";
import { type Bucket, StorageError } from "./bucket.ts";

const PLACES = ["sources", "attachments"];
const TO_REMOVE = "to-remove";
const FIRST_RETRY = 30_000;
const LAST_RETRY = 15 * 60_000;

/**
 * Pages, pictures and uploads. Every file is written to this disk first. With a bucket, it then moves there in the
 * background, and only leaves the disk once the bucket has all of it. So nothing is lost while S3 is away, and files
 * from before S3 was set up move by themselves.
 */
export class Files {
  #dir: string;
  #bucket: Bucket | null;
  #owner: string;
  #working: Promise<void> | null = null;
  #again = false;
  #timer: Timer | null = null;
  #retry = FIRST_RETRY;
  #error: string | null = null;
  #ours = false;
  #stopped = false;
  /** Counts the writes of each file, so a file that changed while it moved is not removed. */
  #writes = new Map<string, number>();

  /** `owner` names this library, so two libraries never mix in one bucket. */
  constructor(dir: string, bucket: Bucket | null = null, owner = "") {
    this.#dir = dir;
    this.#bucket = bucket;
    this.#owner = owner;
  }

  write(key: string, body: Uint8Array | string) {
    const path = join(this.#dir, key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    this.#writes.set(key, (this.#writes.get(key) ?? 0) + 1);
    rmSync(this.#mark(key), { force: true });
    this.#soon();
  }

  /** Null when the file is in neither place. */
  async read(key: string): Promise<Uint8Array | null> {
    try {
      return readFileSync(join(this.#dir, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return (await this.#bucket?.read(key)) ?? null;
  }

  remove(key: string) {
    rmSync(join(this.#dir, key), { force: true });
    if (!this.#bucket) return;
    // Remembered on disk, because S3 may be away or the program may stop before it is gone there too.
    mkdirSync(join(this.#dir, TO_REMOVE), { recursive: true });
    writeFileSync(this.#mark(key), "");
    this.#soon();
  }

  status(): StorageStatus {
    return {
      folder: this.#dir,
      bucket: this.#bucket?.name ?? null,
      waiting: this.#bucket ? this.#waiting().length : 0,
      error: this.#error,
    };
  }

  /** Moves everything that waits. Resolves when it is done or has failed, and then tries again by itself. */
  sync(): Promise<void> {
    if (!this.#bucket || this.#stopped) return Promise.resolve();
    this.#again = true;
    this.#working ??= this.#work(this.#bucket).finally(() => {
      this.#working = null;
    });
    return this.#working;
  }

  /** Puts something in the bucket that is made only for it, such as a backup. */
  async keep(key: string, body: Uint8Array) {
    if (!this.#bucket) return;
    await this.#claim(this.#bucket);
    await this.#bucket.write(key, body);
  }

  async stop() {
    this.#stopped = true;
    if (this.#timer) clearTimeout(this.#timer);
    await this.#working;
  }

  async #work(bucket: Bucket) {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    try {
      await this.#claim(bucket);
      while (this.#again && !this.#stopped) {
        this.#again = false;
        for (const key of this.#waiting()) {
          if (this.#stopped) return;
          await this.#move(bucket, key);
        }
        for (const mark of list(join(this.#dir, TO_REMOVE))) {
          await bucket.remove(decodeURIComponent(mark));
          rmSync(join(this.#dir, TO_REMOVE, mark), { force: true });
        }
      }
      this.#error = null;
      this.#retry = FIRST_RETRY;
    } catch (error) {
      this.#error = error instanceof Error ? error.message : String(error);
      if (!(error instanceof StorageError)) console.error(error);
      if (!this.#stopped) this.#timer = setTimeout(() => void this.sync(), this.#retry);
      this.#retry = Math.min(this.#retry * 2, LAST_RETRY);
    }
  }

  async #move(bucket: Bucket, key: string) {
    const path = join(this.#dir, key);
    const before = this.#writes.get(key);
    const body = await Bun.file(path)
      .bytes()
      .catch(() => null);
    // Deleted while others were moving.
    if (!body) return;
    await bucket.write(key, body);
    if ((await bucket.size(key)) !== body.length)
      throw new StorageError(`S3 did not keep all of a file, so it stays on this computer.`);
    if (this.#writes.get(key) === before) rmSync(path, { force: true });
    else this.#again = true;
  }

  /** The first library to use a bucket writes its name there. */
  async #claim(bucket: Bucket) {
    if (this.#ours) return;
    const found = await bucket.read("library-id");
    const owner = found && new TextDecoder().decode(found);
    if (owner === null) await bucket.write("library-id", this.#owner);
    else if (owner !== this.#owner)
      throw new StorageError(
        `"${bucket.name}" holds another Co-Bench library, so nothing was sent. Start with --restore in an empty folder to use that library here, or set CO_BENCH_S3_PREFIX to keep both.`,
      );
    this.#ours = true;
  }

  #waiting(): string[] {
    return PLACES.flatMap((place) =>
      list(join(this.#dir, place), true).map((name) => `${place}/${name}`),
    );
  }

  #soon() {
    // A failed try has set its own time to try again.
    if (this.#bucket && !this.#stopped) this.#timer ??= setTimeout(() => void this.sync(), 500);
  }

  #mark(key: string) {
    return join(this.#dir, TO_REMOVE, encodeURIComponent(key));
  }
}

/** The files in a folder, with "/" between folders on every system. Empty when there is no such folder. */
function list(folder: string, recursive = false): string[] {
  try {
    return readdirSync(folder, { recursive, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => relative(folder, join(f.parentPath, f.name)).replaceAll("\\", "/"));
  } catch {
    return [];
  }
}

/** The files in a folder with what is inside them, for a backup. */
export const contents = (folder: string): Record<string, Uint8Array> =>
  Object.fromEntries(
    list(folder, true)
      .filter((name) => statSync(join(folder, name)).size > 0)
      .map((name) => [name, readFileSync(join(folder, name))]),
  );
