import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Said } from "../server/youtube.ts";

// A stand-in for yt-dlp. Like YouTube, it refuses translations, which are automatic captions without "-orig".
const YT_DLP = `#!/bin/sh
all="$*"
while [ "$1" != "-o" ]; do shift; done
out=$2
vtt() { printf 'WEBVTT\\n\\n00:00:01.000 --> 00:00:02.000\\n%s\\n' "$2" > "$out.$1.vtt"; }
case "$all" in
  *--write-auto-subs*)
    case "$all" in *--sub-langs\\ en,*|*,ja,*) echo "ERROR: HTTP Error 429: Too Many Requests" >&2; exit 1;; esac
    case "$all" in *spokenwords) vtt ja-orig "手は箱です";; *blockedall) echo "HTTP Error 429" >&2; exit 1;; esac;;
  *) case "$all" in *bypeople0) vtt en-GB "Written by a person";; esac;;
esac
`;
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-youtube-"));
  writeFileSync(join(dir, "yt-dlp"), YT_DLP);
  chmodSync(join(dir, "yt-dlp"), 0o755);
});
afterAll(() => {
  rmSync(dir, { recursive: true });
});

/** In a program of its own, because Bun looks programs up in the PATH it was started with. */
async function read(id: string): Promise<Said> {
  const code = `import { readTranscript } from "${join(import.meta.dir, "../server/youtube.ts")}";
    console.log(JSON.stringify(await readTranscript("${id}")));`;
  const run = Bun.spawn([process.execPath, "-e", code], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, CO_BENCH_PC_PORT: "" },
    stderr: "inherit",
  });
  return (await new Response(run.stdout).json()) as Said;
}

test("reads the spoken language, and never asks for a translation, which YouTube refuses", async () => {
  expect(await read("spokenwords")).toEqual({ text: "[0:01] 手は箱です" });
});

test("falls back to captions that a person wrote", async () => {
  expect(await read("bypeople0")).toEqual({ text: "[0:01] Written by a person" });
});

test("tells a video without captions from one that YouTube refuses", async () => {
  expect((await read("nocaptions")).missing).toContain("no English or Japanese captions");
  expect((await read("blockedall")).missing).toContain("refuses requests");
});
