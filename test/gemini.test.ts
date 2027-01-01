import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ask, LimitError } from "../server/agent.ts";
import type { WorkerDesk } from "../server/workers.ts";
import { missed } from "../server/conversation.ts";
import { gemini, whyEmpty } from "../server/gemini.ts";
import { findAntigravity, geminiEnv } from "../server/gemini-home.ts";
import { ClaimTools } from "../server/claims.ts";
import { JobTools } from "../server/job-tools.ts";
import { LibraryTools } from "../server/library-tools.ts";
import { ProfileTools } from "../server/profile-tools.ts";
import { TableTools } from "../server/table-tools.ts";
import { Skills } from "../server/skills.ts";
import { standIn, standInFetcher, standInLook, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";
import { readUpload } from "../server/uploads.ts";
import type { AnswerUsage, Step, Turn } from "../shared/types.ts";

type Part = {
  text?: string;
  inlineData?: { mimeType: string };
  functionCall?: { name: string; args: object };
};
type Body = {
  tools?: { functionDeclarations?: { name: string }[] }[];
  systemInstruction?: { parts: Part[] };
  contents: { parts: Part[] }[];
};

let dir: string;
let asked: Body[];
/** What the pretend Gemini says next. The last one repeats. */
let says: (Part | "limit" | "wait")[];
let server: Bun.Server<undefined>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-gemini-"));
  asked = [];
  says = [{ text: "Start with a box." }];
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 60,
    async fetch(req) {
      if (req.method === "GET") return Response.json({ models: [] });
      const body = (await req.json()) as Body;
      // It also asks small things of its own, such as a title.
      if (!body.tools?.length) return Response.json({ candidates: [] });
      asked.push(body);
      const next = says.length > 1 ? says.shift()! : says[0]!;
      if (next === "wait") await Bun.sleep(20_000);
      if (typeof next === "string")
        return Response.json(
          {
            error: {
              code: 429,
              message: "You exceeded your current quota",
              status: "RESOURCE_EXHAUSTED",
            },
          },
          { status: 429 },
        );
      const answer = {
        candidates: [{ content: { role: "model", parts: [next] }, finishReason: "STOP", index: 0 }],
        // Google counts what it reused as part of the prompt.
        usageMetadata: {
          promptTokenCount: 1000,
          cachedContentTokenCount: 900,
          candidatesTokenCount: 20,
          totalTokenCount: 1020,
        },
      };
      return new Response(`data: ${JSON.stringify(answer)}\n\n`, {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
});
afterEach(() => {
  void server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

/** The real Antigravity, with a pretend Gemini behind it. */
const open = () =>
  gemini(join(dir, "gemini"), {
    more: { modelProvider: "gemini" },
    env: { GEMINI_API_KEY: "pretend", GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${server.port}` },
  });

function ask(more: Partial<Ask> = {}) {
  const store = new Store(dir);
  const space = store.createSpace("Drawing", "learn");
  const steps: Step[] = [];
  const usage: AnswerUsage[] = [];
  const onStep = (step: Step) => void steps.push(step);
  const full: Ask = {
    role: "main",
    space,
    question: "How do I draw hands?",
    attachments: [],
    about: [],
    skill: null,
    skills: new Skills(join(dir, "skills"), standInFetcher),
    choice: { model: "gemini-4-neon", effort: "low" },
    history: [],
    sessionId: null,
    told: {},
    read: null,
    listen: null,
    tools: new LibraryTools(store, standInReader, space.id, onStep),
    profile: new ProfileTools(store, space.id, onStep),
    jobs: new JobTools(store, standInLook, space.id, onStep, () => {}, null),
    claims: new ClaimTools(
      { store, look: standInLook, reader: standInReader, judge: standIn().judge },
      {
        spaceId: space.id,
        main: { model: null, effort: null },
        signal: new AbortController().signal,
      },
      onStep,
      () => {},
    ),
    tables: new TableTools(store, space.id, false, onStep, () => {}),
    desk: null,
    signal: new AbortController().signal,
    onStep,
    onText: () => {},
    onUsage: (u) => void usage.push(u),
    onSession: () => {},
    onTold: () => {},
    onRead: () => {},
    alone: false,
    ...more,
  };
  return { full, steps, usage, store, space };
}
const turn = (question: string, model: string | null, more: Partial<Turn> = {}): Turn => ({
  id: question,
  spaceId: "s",
  question,
  attachments: [],
  about: [],
  status: "done",
  steps: [],
  answer: `About ${question}`,
  cards: [],
  sources: [],
  error: null,
  planLimit: null,
  usage: model ? { model, effort: null, tokens: null } : null,
  workers: [],
  repeat: null,
  startedAt: null,
  finishedAt: null,
  ...more,
});
const runs = () => readdirSync(join(dir, "gemini", "runs"));

const withAntigravity = test.skipIf(!findAntigravity());

withAntigravity(
  "Gemini gets Co-Bench's tools and a web search, and no terminal or files",
  async () => {
    says = [
      {
        functionCall: { name: "run_command", args: { CommandLine: "touch /tmp/co-bench-escaped" } },
      },
      {
        functionCall: {
          name: "mcp_library_save_note",
          args: {
            title: "Palm",
            reason: "To repeat.",
            labels: ["Hands"],
            folder: "Hands",
            text: "Box.",
            // Antigravity adds this to every tool.
            toolSummary: "Saving",
          },
        },
      },
      { text: "Saved." },
    ];
    const { full, usage, store, space } = ask();
    expect(await open().ask(full)).toBe("Saved.");
    const offered = asked[0]!.tools!.flatMap(
      (t) => t.functionDeclarations?.map((f) => f.name) ?? [],
    );
    // These only list and stop work of its own, or read from the tools it already has.
    const harmless = ["manage_task", "list_resources", "read_resource", "search_web"];
    expect(offered.filter((n) => !n.startsWith("mcp_library_")).toSorted()).toEqual(
      harmless.toSorted(),
    );
    expect(offered).toContain("mcp_library_open_page");
    expect(offered).not.toContain("mcp_library_start_worker");
    expect(existsSync("/tmp/co-bench-escaped")).toBe(false);
    expect(store.sources(space.id).map((s) => s.title)).toEqual(["Palm"]);
    const rules = asked[0]!.systemInstruction!.parts.map((p) => p.text).join("");
    expect(rules).toContain("## Check, do not guess");
    expect(rules).toContain("call mcp_library_use_skill");
    expect(usage.at(-1)).toMatchObject({
      model: "gemini-4-neon",
      effort: "low",
      tokens: { read: 3000, cached: 2700, written: 60 },
    });
    expect(runs()).toEqual([]);
  },
  40_000,
);

const card = {
  title: "Copy it",
  steps: ["Open", "Click"].map((title) => ({ title, text: title })),
};
const show = (args: object, name = "mcp_library_show_steps") => ({
  functionCall: { name, args: { ...args, toolSummary: "Showing" } },
});
for (const [why, call] of [
  ["a title that is too long", show({ ...card, title: "x".repeat(70) })],
  ["a name that is not complete", show(card, "show_steps")],
  [
    "a picture that is not there",
    show({ ...card, steps: card.steps.map((s) => ({ ...s, sourceId: "gone" })) }),
  ],
] as const)
  withAntigravity(
    `steps that were refused for ${why} still come`,
    async () => {
      const promise = { text: "Here are the steps." };
      says = [call, promise, show(card), { text: "Follow these." }];
      const shown: string[] = [];
      const { full, store, space, usage } = ask();
      const tools = new LibraryTools(
        store,
        standInReader,
        space.id,
        () => {},
        (c) => {
          shown.push(c.kind);
          return "c1";
        },
      );
      expect((await open().ask({ ...full, tools })).trim()).toBe("Follow these.");
      expect(shown).toEqual(["steps"]);
      expect(JSON.stringify(asked.at(-1)!.contents)).toContain("the user sees nothing of it");
      expect(usage.at(-1)!.tokens).toEqual({ read: 4000, cached: 3600, written: 80 });
      const rules = asked[0]!.systemInstruction!.parts.map((p) => p.text).join("");
      expect(rules).toContain("- mcp_library_show_steps: something to do in order");
      expect(rules).not.toContain("mcp_library_mcp_library_");
    },
    40_000,
  );

withAntigravity(
  "Gemini can start workers, and a worker of its own gets only the research tools",
  async () => {
    const started: object[] = [];
    says = [
      {
        functionCall: {
          name: "mcp_library_start_worker",
          args: { title: "Hands", brief: "Find lessons on hands.", toolSummary: "Asking" },
        },
      },
      { text: "On it." },
    ];
    // Only what the tools and the rules read.
    const desk = {
      fixedModel: null,
      outline: () => "",
      start: (job: object) => {
        started.push(job);
        return "Started.";
      },
    } as unknown as WorkerDesk;
    expect(await open().ask(ask({ desk }).full)).toBe("On it.");
    expect(started).toEqual([{ title: "Hands", brief: "Find lessons on hands.", skill: null }]);

    asked.length = 0;
    says = [{ text: "Report." }];
    expect(await open().ask(ask({ role: "worker" }).full)).toBe("Report.");
    const offered = asked[0]!.tools!.flatMap(
      (t) => t.functionDeclarations?.map((f) => f.name) ?? [],
    );
    for (const name of ["open_page", "use_skill", "save_source"])
      expect(offered).toContain(`mcp_library_${name}`);
    for (const name of ["start_worker", "remember", "delete_sources"])
      expect(offered).not.toContain(`mcp_library_${name}`);
  },
  40_000,
);

withAntigravity(
  "it gets the conversation, pictures and PDFs, and a stop ends it at once",
  async () => {
    const pdf = new File([Bun.file(new URL("fixtures/hands.pdf", import.meta.url))], "hands.pdf", {
      type: "application/pdf",
    });
    const attachments = [{ ...(await readUpload(pdf)), id: "f1" }];
    const history = [turn("the palm", "claude-opus-5-6")];
    await open().ask(ask({ attachments, history, question: "/usage" }).full);
    const sent = asked[0]!.contents.flatMap((c) => c.parts);
    const words = sent.map((p) => p.text ?? "").join("\n");
    expect(words).toContain("About the palm");
    expect(words).toContain("The user wrote: /usage");
    expect(sent.some((p) => p.inlineData?.mimeType === "application/pdf")).toBe(true);

    says = ["wait"];
    const stop = new AbortController();
    const answer = open().ask(ask({ signal: stop.signal }).full);
    answer.catch(() => {});
    while (asked.length < 2) await Bun.sleep(50);
    const from = Date.now();
    stop.abort();
    expect(answer).rejects.toThrow();
    await answer.catch(() => {});
    expect(Date.now() - from).toBeLessThan(2000);
    expect(runs()).toEqual([]);
  },
  40_000,
);

withAntigravity(
  "Gemini hears and watches files, in its own turn and for Claude",
  async () => {
    const recording = async (name: string) => {
      const file = new File([Bun.file(new URL(`fixtures/${name}`, import.meta.url))], name);
      const upload = await readUpload(file);
      if (upload.kind !== "recording") throw new Error(upload.kind);
      return upload;
    };
    const types = (body: Body) =>
      body.contents.flatMap((c) => c.parts).flatMap((p) => p.inlineData?.mimeType ?? []);
    const files = await Promise.all(
      ["tone.mp3", "tone.m4a", "tone.webm", "clip.mp4"].map(recording),
    );
    const attachments = files.map((f, i) => ({ ...f, id: `f${i}` }));
    await open().ask(ask({ attachments }).full);
    expect(types(asked[0]!)).toEqual(["audio/mpeg", "audio/m4a", "audio/webm", "video/mp4"]);

    says = [{ text: "One note, at 0:00." }];
    const { signal } = new AbortController();
    expect(await open().listen(files[0]!, "What do you hear?", signal)).toBe("One note, at 0:00.");
    const sent = asked.at(-1)!;
    expect(types(sent)).toEqual(["audio/mpeg"]);
    expect(JSON.stringify(sent.contents)).toContain("What do you hear?");
    expect(JSON.stringify(sent.tools)).not.toContain("mcp_library_");

    says = [{ text: "[]" }];
    const choice = { model: "gemini-4-neon", effort: "low" as const };
    expect(await open().judge("You check.", "A page.", choice, signal)).toBe("[]");
    expect(JSON.stringify(asked.at(-1))).toContain("You check.");
    expect(runs()).toEqual([]);
  },
  40_000,
);

withAntigravity(
  "without a login it says how to sign in, and lists the models with one",
  async () => {
    const out = await gemini(join(dir, "out")).status();
    expect(out).toMatchObject({
      state: "signed-out",
      reason: "Gemini is not signed in to Google.",
    });
    const status = await open().status();
    if (status.state !== "ok") throw new Error(status.reason);
    expect(status.models.find((m) => m.id === "gemini-4-neon")?.efforts).toContain("high");
    expect(status.models.every((m) => m.id.startsWith("gemini-"))).toBe(true);
    const old = ask({ choice: { model: "gemini-0", effort: null } }).full;
    expect(open().ask(old)).rejects.toThrow("Pick another one");
  },
  40_000,
);

withAntigravity(
  "a used up Google plan is told apart from other trouble",
  async () => {
    says = ["limit"];
    const answer = open().ask(ask().full);
    answer.catch(() => {});
    expect(answer).rejects.toBeInstanceOf(LimitError);
    await answer.catch(() => {});
  },
  60_000,
);

test("an empty answer tells apart a used up plan, a lost login and the rest", () => {
  const used = whyEmpty("attempt 1 failed (Error 429, Message: You exceeded your current quota)");
  expect(used).toBeInstanceOf(LimitError);
  expect(whyEmpty("oauth2: invalid_grant").message).toContain("not signed in");
  expect(whyEmpty("all fine, quotaProject=").message).toContain("gave no answer");
});

test("what a crash left behind is gone before the first answer starts", () => {
  const base = join(dir, "crashed");
  mkdirSync(join(base, "runs", "old"), { recursive: true });
  gemini(base);
  expect(existsSync(join(base, "runs"))).toBe(false);
});

test("no key or cloud project that costs money reaches Antigravity", async () => {
  await mkdir(join(dir, "home"));
  process.env.GEMINI_API_KEY = "paid";
  process.env.GOOGLE_CLOUD_PROJECT = "paid";
  try {
    const env = geminiEnv(join(dir, "home"));
    expect(Object.values(env)).not.toContain("paid");
    expect(env.HOME).toBe(join(dir, "home"));
  } finally {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_CLOUD_PROJECT;
  }
});

test("Claude hears what Gemini answered while its plan was used up", () => {
  const gone = turn("limit", "claude-opus-5-6", { status: "failed" });
  const history = [
    turn("a", "claude-opus-5-6"),
    gone,
    turn("b", "gemini-4-neon"),
    gone,
    turn("c", "gemini-4-neon"),
    gone,
  ];
  expect(missed(history).map((t) => t.question)).toEqual(["b", "c"]);
  expect(missed([...history, turn("d", "claude-opus-5-6")])).toEqual([]);
});
