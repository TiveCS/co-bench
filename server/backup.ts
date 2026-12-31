import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { type Bucket, StorageError } from "./bucket.ts";
import { contents, type Files } from "./files.ts";
import type { Store } from "./store.ts";

// The database cannot live in S3, so a copy goes there: one for each day of the week, each replaced a week later.

const EVERY = 15 * 60_000;
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const place = (day: number) => `backup/${day}.tar.gz`;

/** Backs up now and then every 15 minutes when something changed. Returns the way to stop. */
export function keepBackups(store: Store, files: Files, skills: string): () => Promise<void> {
  let last: number | null = null;
  const run = async () => {
    const now = store.changes();
    if (now === last) return;
    const archive = new Bun.Archive(
      {
        "library.db": store.copy(),
        ...Object.fromEntries(
          Object.entries(contents(skills)).map(([name, body]) => [`skills/${name}`, body]),
        ),
      },
      { compress: "gzip" },
    );
    try {
      await files.keep(place(new Date().getDay()), await archive.bytes());
      last = now;
    } catch (error) {
      console.error(`The backup failed. ${error instanceof Error ? error.message : ""}`.trim());
    }
  };
  let working = run();
  const timer = setInterval(() => {
    working = working.then(run);
  }, EVERY);
  return async () => {
    clearInterval(timer);
    await working;
    await run();
  };
}

/** Puts the newest backup into an empty folder. Returns when it was made. */
export async function restore(bucket: Bucket, folder: string): Promise<Date> {
  if (existsSync(join(folder, "library.db")))
    throw new StorageError(
      `There already is a library in ${folder}. Restore into an empty folder.`,
    );
  // Unlike the checks below, this one also tells when the bucket or the keys are wrong.
  await bucket.read("library-id");
  const found = await Promise.all(
    DAYS.map(async (day) => ({ day, at: await bucket.savedAt(place(day)) })),
  );
  const newest = found
    .flatMap(({ day, at }) => (at ? [{ day, at }] : []))
    .toSorted((a, b) => b.at.getTime() - a.at.getTime())[0];
  const packed = newest && (await bucket.read(place(newest.day)));
  if (!packed) throw new StorageError(`There is no backup in "${bucket.name}".`);
  const files = [...(await new Bun.Archive(packed).files())];
  // Left behind by a database that is gone. They would spoil the restored one.
  for (const end of ["-wal", "-shm"]) rmSync(join(folder, `library.db${end}`), { force: true });
  // The database comes last, so a restore that broke off can simply run again.
  for (const [name, body] of files.toSorted(
    ([a], [b]) => +(a === "library.db") - +(b === "library.db"),
  )) {
    const path = resolve(folder, name);
    if (!path.startsWith(resolve(folder) + sep)) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, await body.bytes());
  }
  return newest.at;
}
