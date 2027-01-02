import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allow, withKey } from "../server/let-pc-in.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { pcPort, reachesYouTube } from "../server/pc.ts";
import { Store } from "../server/store.ts";
import { type Pc, Transcripts } from "../server/transcripts.ts";
import type { Source } from "../shared/types.ts";
import type { Said } from "../server/youtube.ts";

let dir: string;
let store: Store;
let space: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-pc-"));
  store = new Store(dir);
  space = store.createSpace("Drawing", "learn").id;
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true });
});

const AWAY: Said = { text: null, missing: "Off.", later: "away" };
const save = (videoId: string, said: Said = AWAY) =>
  store.saveSource(space, {
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: videoId,
    kind: "video",
    reason: "R",
    labels: [],
    folder: null,
    image: null,
    ...said,
  });
const now = (id: string) => store.source(space, id)!;

/** A PC that answers from a list, and remembers what it was asked. */
function pretend(answers: Record<string, Said | (() => Said)>) {
  const asked: string[] = [];
  const pc: Pc & { on: boolean } = {
    on: true,
    connected: async () => pc.on,
    read: async (videoId) => {
      asked.push(videoId);
      const answer = answers[videoId]!;
      return typeof answer === "function" ? answer() : answer;
    },
  };
  let changes = 0;
  const transcripts = new Transcripts(
    store,
    pc,
    (event) => void ("library" in event && changes++),
    0,
  );
  return { pc, asked, transcripts, changes: () => changes };
}

test("a waiting video gets its transcript once the PC is on, and can then be found by its words", async () => {
  const { id } = save("aaaaaaaaaaa");
  expect(now(id)).toMatchObject({ waiting: true, hasCopy: false });
  const { pc, asked, transcripts, changes } = pretend({
    aaaaaaaaaaa: { text: "[0:00] The thumb starts low." },
  });
  pc.on = false;
  await transcripts.fetch();
  expect(asked).toEqual([]);
  expect(transcripts.status()).toMatchObject({ state: "away", waiting: 1, seenAt: null });
  pc.on = true;
  await transcripts.fetch();
  expect(now(id)).toMatchObject({ waiting: false, hasCopy: true });
  expect(store.text(now(id))).toBe("[0:00] The thumb starts low.");
  expect(store.search(space, "thumb").map((h) => h.source.id)).toEqual([id]);
  expect(changes()).toBe(1);
  expect(transcripts.status()).toMatchObject({ state: "idle", waiting: 0 });
  await transcripts.fetch();
  expect(asked).toHaveLength(1);
});

test("a video without captions stops waiting, and is not tried again after a restart", async () => {
  // Saved as a link only, before the PC was set up.
  const { id } = save("aaaaaaaaaaa", { text: null, missing: "Blocked." });
  expect(now(id).waiting).toBe(false);
  const { asked, transcripts } = pretend({ aaaaaaaaaaa: { text: null, missing: "None." } });
  store.waitForTranscripts();
  expect(now(id).waiting).toBe(true);
  await transcripts.fetch();
  store.waitForTranscripts();
  expect(now(id).waiting).toBe(false);
  expect(asked).toHaveLength(1);
});

test("when YouTube refuses, the rest waits instead of asking on", async () => {
  const ids = ["aaaaaaaaaaa", "bbbbbbbbbbb"].map((v) => save(v).id);
  const no: Said = { text: null, missing: "No.", later: "refused" };
  const { asked, transcripts } = pretend({ aaaaaaaaaaa: no, bbbbbbbbbbb: no });
  await transcripts.fetch();
  await transcripts.fetch();
  expect(asked).toHaveLength(1);
  const { state, nextAt } = transcripts.status();
  expect(state).toBe("resting");
  expect(Date.parse(nextAt!)).toBeGreaterThan(Date.now());
  expect(ids.map((id) => now(id).waiting)).toEqual([true, true]);
});

test("a PC that goes to sleep halfway does not count as a failure, but three failures do", async () => {
  const { id } = save("aaaaaaaaaaa");
  const failed: Said = { text: null, missing: "Broke.", later: "failed" };
  const { pc, transcripts } = pretend({
    aaaaaaaaaaa: () => {
      pc.on = !sleeps;
      return failed;
    },
  });
  let sleeps = true;
  for (let i = 0; i < 4; i++) {
    pc.on = true;
    await transcripts.fetch();
  }
  expect(now(id).waiting).toBe(true);
  expect(transcripts.status().state).toBe("away");
  sleeps = false;
  pc.on = true;
  await transcripts.fetch();
  await transcripts.fetch();
  expect(now(id).waiting).toBe(true);
  expect(transcripts.status()).toMatchObject({ state: "failed", problem: "Broke." });
  await transcripts.fetch();
  expect(now(id)).toMatchObject({ waiting: false, hasCopy: false });
});

test("nothing waits when Co-Bench does not use a PC", () => {
  const { id } = save("aaaaaaaaaaa");
  store.stopWaiting();
  expect(now(id).waiting).toBe(false);
});

test("the agent is told that the words still come, and not to guess them", async () => {
  const tools = new LibraryTools(
    store,
    async () => ({ kind: "video", image: null, ...AWAY }),
    space,
    () => {},
  );
  const url = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
  const told = await tools.save({ url, title: "Hands", reason: "R", labels: [], folder: null });
  expect(told).toContain("do not say what is inside");
  expect(told).toContain("adds it by itself");
  const [{ id }] = store.sources(space) as [Source];
  expect(await tools.fetchNow(id)).toContain("Off.");
  expect(await tools.openPage(url, 0)).toContain("cannot be read now");
});

test("asking about a waiting video fetches it at once", async () => {
  const { id } = save("aaaaaaaaaaa");
  const tools = new LibraryTools(
    store,
    async () => ({ kind: "video", image: null, text: "[0:00] The palm is a box." }),
    space,
    () => {},
  );
  expect(await tools.fetchNow(id)).toBeNull();
  expect(tools.read(id)).toContain("The palm is a box.");
});

test("after YouTube refused, the user can go on at once", async () => {
  const { id } = save("aaaaaaaaaaa");
  let answer: Said = { text: null, missing: "No.", later: "refused" };
  const { transcripts } = pretend({ aaaaaaaaaaa: () => answer });
  await transcripts.fetch();
  answer = { text: "Words" };
  transcripts.tryNow();
  while (now(id).waiting) await Bun.sleep(1);
  expect(store.text(now(id))).toBe("Words");
});

const listening = (server: Server) =>
  new Promise<number>((done) => {
    server.listen(0, "127.0.0.1", () => done((server.address() as { port: number }).port));
  });

test("a line that is open but silent, as after the PC fell asleep, does not count as connected", async () => {
  const silent = createServer(() => {});
  const closes = createServer((line) => line.end());
  const refuses = createServer((line) => {
    line.once("data", () => {
      line.write(Uint8Array.of(5, 0));
      line.once("data", () => line.write(Uint8Array.of(5, 2, 0, 1, 0, 0, 0, 0, 0, 0)));
    });
  });
  for (const server of [silent, closes, refuses]) {
    expect(await reachesYouTube(await listening(server), 200)).toBe(false);
    server.close();
  }
});

test("the port must be a real one", () => {
  expect(pcPort({})).toBeNull();
  expect(pcPort({ CO_BENCH_PC_PORT: "47470" })).toBe(47470);
  expect(() => pcPort({ CO_BENCH_PC_PORT: "yes" })).toThrow("CO_BENCH_PC_PORT");
});

test("the PC's key is added once, can only open the line, and leaves other keys alone", () => {
  const key = (letter: string) => `ssh-ed25519 ${letter.repeat(68)}`;
  const first = withKey("ssh-rsa AAAA mine\n", allow(key("A"), "/srv/co-bench/scripts/pc-line.sh"));
  expect(first).toStartWith("ssh-rsa AAAA mine\nrestrict,");
  expect(first).toContain("command=");
  const second = withKey(first, allow(key("B"), "/srv/co-bench/scripts/pc-line.sh"));
  expect(second.trim().split("\n")).toHaveLength(2);
  expect(second).not.toContain(key("A"));
  expect(() => allow(`${key("A")}",command="rm`, "/x")).toThrow("not the key");
  expect(() => allow("ssh-rsa AAAA", "/x")).toThrow("not the key");
});

test("a new transcript replaces the old one, which stays when nothing comes", async () => {
  const { id } = save("aaaaaaaaaaa", { text: "箱を描く" });
  let said: Said = { text: null, missing: "Nothing." };
  const asked: unknown[] = [];
  const tools = new LibraryTools(
    store,
    async (_url, language) => {
      asked.push(language);
      return { kind: "video", image: null, ...said };
    },
    space,
    () => {},
  );
  expect(await tools.fetchAgain(id, "en")).toContain("The old one is still there");
  expect(store.text(now(id))).toContain("箱を描く");
  said = { text: "Draw a box" };
  expect(await tools.fetchAgain(id, "spoken")).toContain("The new transcript is saved");
  expect(asked).toEqual(["en", "spoken"]);
  expect(store.text(now(id))).toContain("Draw a box");
  expect(store.text(now(id))).not.toContain("箱を描く");
  expect(tools.search("Draw a box")).toContain(id);
  expect(tools.search("箱を描く")).not.toContain(id);
});
