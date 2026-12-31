import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keepBackups, restore } from "../server/backup.ts";
import { type Bucket, bucketFrom, StorageError } from "../server/bucket.ts";
import { Files } from "../server/files.ts";
import { Store } from "../server/store.ts";
import { planOnlyEnv } from "../server/plan-guard.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-files-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const bytes = (text: string) => new TextEncoder().encode(text);
const words = (body: Uint8Array | null) => body && new TextDecoder().decode(body);

/** A bucket in memory that can be away. */
function fake() {
  const held = new Map<string, { body: Uint8Array; at: Date }>();
  const state = { away: false, onWrite: (_key: string) => {} };
  const up = () => {
    if (state.away) throw new StorageError("S3 cannot be reached.");
  };
  const bucket: Bucket = {
    name: "box",
    write: async (key, body) => {
      up();
      const whole = new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
      state.onWrite(key);
      held.set(key, { body: whole, at: new Date() });
    },
    read: async (key) => (up(), held.get(key)?.body ?? null),
    size: async (key) => (up(), held.get(key)?.body.length ?? null),
    savedAt: async (key) => (up(), held.get(key)?.at ?? null),
    remove: async (key) => (up(), void held.delete(key)),
  };
  return { bucket, held, state };
}
const KEY = "sources/a/1.image";

test("a file moves to the bucket, leaves the disk, and can still be read", async () => {
  const { bucket, held } = fake();
  const files = new Files(dir, bucket, "me");
  files.write(KEY, bytes("picture"));
  expect(files.status().waiting).toBe(1);
  await files.sync();
  expect(existsSync(join(dir, KEY))).toBe(false);
  expect(held.has(KEY)).toBe(true);
  expect(words(await files.read(KEY))).toBe("picture");
  expect(files.status()).toMatchObject({ waiting: 0, error: null });
  files.remove(KEY);
  await files.sync();
  expect(held.has(KEY)).toBe(false);
  expect(await files.read(KEY)).toBeNull();
  await files.stop();
});

test("while the bucket is away, everything works from the disk and moves later", async () => {
  const { bucket, held, state } = fake();
  state.away = true;
  const files = new Files(dir, bucket, "me");
  files.write(KEY, bytes("picture"));
  await files.sync();
  expect(files.status()).toMatchObject({ waiting: 1, error: "S3 cannot be reached." });
  expect(words(await files.read(KEY))).toBe("picture");
  await files.stop();

  // A new start picks it up again.
  state.away = false;
  const later = new Files(dir, bucket, "me");
  await later.sync();
  expect(words(held.get(KEY)!.body)).toBe("picture");
  // Deleted while it is away, so it is removed on the next try.
  state.away = true;
  later.remove(KEY);
  await later.sync();
  expect(held.has(KEY)).toBe(true);
  await later.stop();
  state.away = false;
  const last = new Files(dir, bucket, "me");
  await last.sync();
  expect(held.has(KEY)).toBe(false);
  await last.stop();
});

test("a file that changes or is deleted while it moves ends up right", async () => {
  const { bucket, held, state } = fake();
  const files = new Files(dir, bucket, "me");
  files.write(KEY, bytes("old"));
  state.onWrite = (key) => {
    if (key !== KEY) return;
    state.onWrite = () => {};
    files.write(KEY, bytes("new"));
  };
  await files.sync();
  expect(words(held.get(KEY)!.body)).toBe("new");

  files.write(KEY, bytes("newer"));
  state.onWrite = (key) => {
    if (key === KEY) files.remove(KEY);
  };
  await files.sync();
  await files.sync();
  expect(held.has(KEY)).toBe(false);
  await files.stop();
});

test("a file that did not arrive whole stays on the disk", async () => {
  const { bucket } = fake();
  const files = new Files(dir, { ...bucket, size: async () => 1 }, "me");
  files.write(KEY, bytes("picture"));
  await files.sync();
  expect(existsSync(join(dir, KEY))).toBe(true);
  expect(files.status().error).toContain("did not keep all");
  await files.stop();
});

test("two libraries never mix in one bucket", async () => {
  const { bucket, held } = fake();
  const mine = new Files(join(dir, "mine"), bucket, "me");
  await mine.sync();
  const other = new Files(join(dir, "other"), bucket, "someone else");
  other.write(KEY, bytes("picture"));
  await other.sync();
  expect(other.status().error).toContain("another Co-Bench library");
  expect(held.has(KEY)).toBe(false);
  expect(other.keep("backup/1.tar.gz", bytes("x"))).rejects.toThrow("another Co-Bench library");
  await Promise.all([mine.stop(), other.stop()]);
});

test("without a bucket, files stay on the disk", async () => {
  const files = new Files(dir);
  files.write(KEY, bytes("picture"));
  await files.sync();
  expect(words(await files.read(KEY))).toBe("picture");
  files.remove(KEY);
  expect(await files.read(KEY)).toBeNull();
  expect(files.status()).toMatchObject({ bucket: null, waiting: 0 });
});

test("a backup brings the whole library back on another computer", async () => {
  const { bucket } = fake();
  const old = join(dir, "old");
  const store = new Store(old, bucket);
  const skills = join(old, "skills");
  mkdirSync(join(skills, "mine"), { recursive: true });
  writeFileSync(join(skills, "mine", "SKILL.md"), "Do it.");
  const { id } = store.createSpace("Drawing", "learn");
  const saved = store.saveSource(id, {
    url: "https://example.com/a",
    title: "手の描き方",
    kind: "page",
    reason: "Useful",
    labels: [],
    folder: null,
    text: "The thumb starts low.",
    image: { bytes: bytes("picture"), type: "image/png" },
  });
  await store.files.sync();
  const stop = keepBackups(store, store.files, skills);
  store.createSpace("Added after the first backup", "build");
  await stop();
  await store.files.stop();
  store.close();

  const fresh = join(dir, "fresh");
  await restore(bucket, fresh);
  const back = new Store(fresh, bucket);
  expect(back.spaces().map((s) => s.name)).toEqual(["Drawing", "Added after the first backup"]);
  const source = back.source(id, saved.id)!;
  expect(back.text(source)).toBe("The thumb starts low.");
  expect(words((await back.image(source))!.bytes)).toBe("picture");
  expect(await Bun.file(join(fresh, "skills", "mine", "SKILL.md")).text()).toBe("Do it.");
  // The restored library is the same one, so it goes on using the bucket.
  await back.files.sync();
  expect(back.files.status().error).toBeNull();
  await back.files.stop();
  back.close();
  expect(restore(bucket, fresh)).rejects.toThrow("already is a library");
});

test("half a setup is an error, and Claude never sees the keys", () => {
  expect(bucketFrom({})).toBeNull();
  expect(() => bucketFrom({ CO_BENCH_S3_BUCKET: "box" })).toThrow("CO_BENCH_S3_ENDPOINT and");
  expect(planOnlyEnv({ CO_BENCH_S3_SECRET_ACCESS_KEY: "x", PATH: "/bin" })).toEqual({
    PATH: "/bin",
  });
});

test("a text file moves to storage that gives no size for text, as Cloudflare R2 does", async () => {
  const held = new Map<string, { body: Uint8Array<ArrayBuffer>; type: string }>();
  using storage = Bun.serve({
    port: 0,
    async fetch(req) {
      const { pathname } = new URL(req.url);
      if (req.method === "PUT") {
        held.set(pathname, {
          body: await req.bytes(),
          type: req.headers.get("content-type") ?? "",
        });
        return new Response();
      }
      const file = held.get(pathname);
      if (!file) return new Response(null, { status: 404 });
      if (req.method !== "HEAD") return new Response(file.body);
      const size = file.type.startsWith("text/") ? 0 : file.body.length;
      return new Response(null, { headers: { "content-length": `${size}` } });
    },
  });
  const bucket = bucketFrom({
    CO_BENCH_S3_ENDPOINT: storage.url.origin,
    CO_BENCH_S3_BUCKET: "box",
    CO_BENCH_S3_ACCESS_KEY_ID: "id",
    CO_BENCH_S3_SECRET_ACCESS_KEY: "key",
  });
  const files = new Files(dir, bucket, "me");
  files.write("sources/a/1.md", bytes("# A page"));
  await files.sync();
  expect(files.status()).toMatchObject({ waiting: 0, error: null });
  expect(words(await files.read("sources/a/1.md"))).toBe("# A page");
  await files.stop();
});
