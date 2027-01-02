import { query } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Ask } from "../server/agent.ts";
import { claude } from "../server/claude.ts";
import { ClaimTools } from "../server/claims.ts";
import { JobTools } from "../server/job-tools.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { ProfileTools } from "../server/profile-tools.ts";
import { TableTools } from "../server/table-tools.ts";
import { Skills } from "../server/skills.ts";
import { standInFetcher, standInLook, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";
import { readUpload } from "../server/uploads.ts";
import { startTurn } from "./start-turn.ts";

type Block = { type: string; text?: string; id?: string; name?: string; input?: object };
type Body = {
  model: string;
  system: Block[];
  tools?: { name: string }[];
  messages: { role: string; content: string | Block[] }[];
};

let dir: string;
let store: Store;
let spaceId: string;
let server: Bun.Server<undefined>;
let asked: Body[];
/** What came without tools. */
let small: Body[];
/** Tool calls the pretend Claude makes next, one list for each message. */
let calls: { name: string; input: object }[][];
/** How long it says the conversation is. */
let tokens: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-cache-"));
  store = new Store(dir);
  spaceId = store.createSpace("Drawing", "learn").id;
  asked = [];
  small = [];
  calls = [];
  tokens = 10;
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const body = (await req.json().catch(() => null)) as Body | null;
      if (!body?.messages || !new URL(req.url).pathname.endsWith("/messages"))
        return Response.json({ input_tokens: 1 });
      const main = isMain(body);
      (main ? asked : small).push(body);
      const use = (main && calls.shift()) || [];
      const blocks: Block[] = use.length
        ? use.map((c, i) => ({ type: "tool_use", id: `toolu_${asked.length}_${i}`, ...c }))
        : [{ type: "text", text: "Start with a box." }];
      const usage = { input_tokens: tokens, output_tokens: 5 };
      const message = {
        id: `msg_${crypto.randomUUID()}`,
        type: "message",
        role: "assistant",
        model: body.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage,
      };
      const event = (type: string, data: object) =>
        `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
      const parts = blocks.flatMap((b, index) => [
        event("content_block_start", {
          index,
          content_block: b.type === "text" ? { ...b, text: "" } : { ...b, input: {} },
        }),
        event("content_block_delta", {
          index,
          delta:
            b.type === "text"
              ? { type: "text_delta", text: b.text }
              : { type: "input_json_delta", partial_json: JSON.stringify(b.input) },
        }),
        event("content_block_stop", { index }),
      ]);
      const stop_reason = use.length ? "tool_use" : "end_turn";
      return new Response(
        [
          event("message_start", { message }),
          ...parts,
          event("message_delta", { delta: { stop_reason, stop_sequence: null }, usage }),
          event("message_stop", {}),
        ].join(""),
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });
});
afterEach(() => {
  void server.stop(true);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** The questions to the agent, and not what Claude Code asks for itself, such as a summary. */
const isMain = (b: Body) => !!b.tools?.length && JSON.stringify(b.system).includes("Co-Bench");

/** The real Claude Code, talking to the pretend Claude above as if signed in with a plan. */
const pretend = ((args: Parameters<typeof query>[0]) => {
  const run = query({
    ...args,
    options: {
      ...args.options,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        USERPROFILE: dir,
        SYSTEMROOT: process.env.SYSTEMROOT,
        ANTHROPIC_BASE_URL: server.url.origin,
        ANTHROPIC_API_KEY: "pretend",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      },
    },
  });
  const messages = async function* () {
    for await (const m of run)
      yield m.type === "system" && m.subtype === "init" ? { ...m, apiKeySource: "none" } : m;
  };
  return Object.assign(messages(), {
    accountInfo: async () => ({ subscriptionType: "pro", apiProvider: "firstParty" }),
  });
}) as unknown as typeof query;

const ask = (question: string, more: Partial<Ask> = {}) => {
  const nothing = () => {};
  const { sessionId, told, read } = store.session(spaceId);
  return claude(dir, pretend).ask({
    role: "main",
    space: store.space(spaceId)!,
    question,
    attachments: [],
    about: [],
    skill: null,
    skills: new Skills(join(dir, "skills"), standInFetcher),
    choice: { model: "sonnet", effort: "medium" },
    history: [],
    sessionId,
    told,
    read,
    listen: null,
    tools: new LibraryTools(store, standInReader, spaceId, nothing),
    profile: new ProfileTools(store, spaceId, nothing),
    jobs: new JobTools(store, standInLook, spaceId, nothing, () => {}, null),
    claims: new ClaimTools(
      { store, look: standInLook, reader: standInReader, judge: claude(dir, pretend).judge },
      { spaceId, main: { model: "sonnet", effort: null }, signal: new AbortController().signal },
      nothing,
      nothing,
    ),
    tables: new TableTools(store, spaceId, false, nothing, () => {}),
    desk: null,
    signal: new AbortController().signal,
    onStep: nothing,
    onText: nothing,
    onUsage: nothing,
    onSession: (id) => store.setSession(spaceId, id),
    onTold: (now) => store.setTold(spaceId, now),
    alone: false,
    onRead: (now) => store.setRead(spaceId, now),
    ...more,
  });
};
const save = (title: string) =>
  store.saveSource(spaceId, {
    url: `https://example.com/${title}`,
    title,
    kind: "page",
    reason: "To repeat.",
    labels: ["Beginner"],
    folder: title,
    text: "Box.",
    image: null,
  });

/** Everything Claude reads, in order, without the marks that say up to where to keep it. */
const start = (b: Body) => {
  const plain = JSON.stringify([
    b.tools,
    b.system,
    b.messages.map((m) => [
      m.role,
      typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content,
    ]),
  ]).replace(/,"cache_control":\{[^}]*\}/g, "");
  return plain.slice(0, -3);
};
const parts = (b: Body) => {
  const { content } = b.messages.findLast((m) => m.role === "user")!;
  const text = typeof content === "string" ? content : content.map((c) => c.text ?? "").join("\n");
  return [...text.matchAll(/^## (today|user|plans|library|workers)$/gm)].map((m) => m[1]!);
};

test("whoever checks a claim gets the rules and the page, and nothing else", async () => {
  const { signal } = new AbortController();
  const choice = { model: "sonnet", effort: "low" as const };
  const answer = await claude(dir, pretend).judge("You check.", "A page.", choice, signal);
  expect(answer).toBe("Start with a box.");
  expect(asked).toEqual([]);
  const sent = small.find((b) => JSON.stringify(b.messages).includes("A page."))!;
  expect(sent.tools ?? []).toEqual([]);
  expect(JSON.stringify(sent.system)).toContain("You check.");
  expect(JSON.stringify(sent.messages)).not.toContain("Drawing");
});

test("a change in the space is told in the next message and leaves what was sent before as it was", async () => {
  await ask("How do I draw hands?");
  await ask("And a thumb?");
  save("Hands");
  store.saveFact(spaceId, { topic: "Goal", text: "Draw manga.", everywhere: false });
  await ask("What did I save?");
  await ask("Thanks");

  expect(asked.map(parts)).toEqual([
    ["today", "user", "plans", "library"],
    [],
    ["user", "library"],
    [],
  ]);
  for (const [i, body] of asked.entries())
    if (i) expect(start(body)).toStartWith(start(asked[i - 1]!));
}, 60_000);

test("a shortened conversation is told everything again, once", async () => {
  await ask("How do I draw hands?");
  tokens = 120_000;
  await ask("And a thumb?");
  tokens = 10;
  const steps: string[] = [];
  await ask("And a palm?", { onStep: (s) => void steps.push(s.kind) });
  await ask("Thanks");

  expect(steps).toEqual(["shorten"]);
  const after = JSON.stringify(asked.at(-2)!.messages);
  for (const part of ["## user", "## plans", "## library"]) expect(after).toContain(part);
  expect(parts(asked.at(-1)!)).toEqual([]);
}, 60_000);

test("a lost conversation starts over with everything", async () => {
  await ask("How do I draw hands?");
  store.setSession(spaceId, crypto.randomUUID());
  store.setTold(spaceId, { user: "- Nothing yet." });
  await ask("And a thumb?");
  expect(parts(asked.at(-1)!)).toEqual(["today", "user", "plans", "library"]);
}, 60_000);

test("after an hour away a long conversation goes on from a summary, a short one as it was", async () => {
  const steps: string[] = [];
  const onStep = (s: { kind: string }) => void steps.push(s.kind);
  const later = () => {
    const { read } = store.session(spaceId);
    store.setRead(spaceId, { ...read!, at: new Date(Date.now() - 3_700_000).toISOString() });
  };
  const say = async (question: string, more: Partial<Ask> = {}) => {
    const history = store.turns(spaceId);
    const turn = startTurn(store, spaceId, question);
    const answer = await ask(question, { history, onStep, ...more });
    store.finishTurn({ ...turn, status: "done", answer, finishedAt: new Date().toISOString() });
  };
  await say("How do I draw hands?");
  const { sessionId } = store.session(spaceId);
  later();
  tokens = 60_000;
  await say("And a thumb?");
  expect(store.session(spaceId)).toMatchObject({ sessionId, read: { tokens: 60_000 } });
  tokens = 10;
  // Still within the hour.
  await say("And a nail?");
  store.setRead(spaceId, { tokens: 60_000, at: new Date().toISOString() });
  later();
  expect(steps).toEqual([]);

  calls = [[{ name: "mcp__library__read_conversation", input: { words: "thumb" } }]];
  await say("And a palm?");
  expect(steps).toEqual(["summary"]);
  expect(store.session(spaceId).sessionId).not.toBe(sessionId);
  const [first, second] = asked.slice(-2);
  expect(first!.messages.filter((m) => m.role === "assistant")).toEqual([]);
  expect(JSON.stringify(first!.messages)).toMatch(/\(2\) \[[\d-]{10}\] User: And a thumb\?/);
  expect(parts(first!)).toEqual(["today", "user", "plans", "library"]);
  expect(JSON.stringify(second!.messages)).toContain("Message 2:");
}, 60_000);

test("Claude gets a recording by name, and hears it through Gemini", async () => {
  const bytes = await Bun.file(new URL("fixtures/tone.mp3", import.meta.url)).bytes();
  const upload = await readUpload(new File([bytes], "talk.mp3"));
  const id = store.addWaiting(spaceId, {
    question: "How do I sound?",
    attachments: [upload],
    about: [],
    skill: null,
    choice: { model: null, effort: null },
  });
  const { turn } = store.startWaiting(spaceId, id);
  const attachments = await store.uploads(turn);
  const heard: string[] = [];
  const input = { id: attachments[0]!.id, question: "Which words?" };
  calls = [[{ name: "mcp__library__listen", input }]];
  await ask(turn.question, {
    attachments,
    listen: async (file, question) => {
      heard.push(`${file.name} ${file.mime} ${file.bytes.length === bytes.length} ${question}`);
      return "At 0:01 you say hello.";
    },
  });
  expect(heard).toEqual(["talk.mp3 audio/mpeg true Which words?"]);
  expect(JSON.stringify(asked[0]!.messages)).toContain('attached audio \\"talk.mp3\\"');
  expect(JSON.stringify(asked[1]!.messages)).toContain("At 0:01 you say hello.");
}, 60_000);

test("a skill still runs when something changed", async () => {
  await ask("hands", { skill: "roadmap" });
  const { content } = asked[0]!.messages.findLast((m) => m.role === "user")!;
  expect(JSON.stringify(content)).toContain("## library");
  expect(JSON.stringify(asked[0]!.messages)).toContain("<command-name>/co-bench:roadmap");
}, 60_000);

test("tools called together cost one more reading, and tools called in turn cost one each", async () => {
  const look = { name: "mcp__library__list_library", input: {} };
  calls = [[look, look, look]];
  await ask("Look three times");
  expect(asked).toHaveLength(2);
  asked = [];
  calls = [[look], [look], [look]];
  await ask("Look again");
  expect(asked).toHaveLength(4);
}, 60_000);
