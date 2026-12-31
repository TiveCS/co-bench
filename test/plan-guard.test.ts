import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claude, content, earlier } from "../server/claude.ts";
import { planOnlyEnv, requirePlan, requireWithinPlan } from "../server/plan-guard.ts";

test("keys and paid providers never reach Claude", () => {
  const env = {
    PATH: "/bin",
    CLAUDE_CONFIG_DIR: "/c",
    ANTHROPIC_API_KEY: "k",
    anthropic_auth_token: "t",
    ANTHROPIC_BASE_URL: "u",
    CLAUDE_CODE_USE_BEDROCK: "1",
    CLAUDE_CODE_OAUTH_TOKEN: "o",
    GONE: undefined,
  };
  expect(planOnlyEnv(env)).toEqual({ PATH: "/bin", CLAUDE_CONFIG_DIR: "/c" });
});

test("accepts a plan login only", () => {
  expect(requirePlan({ subscriptionType: "pro", apiProvider: "firstParty" })).toBe("pro");
  expect(() => requirePlan({ subscriptionType: "pro", apiKeySource: "ANTHROPIC_API_KEY" })).toThrow(
    "API key",
  );
  expect(() => requirePlan({ apiProvider: "bedrock" })).toThrow("paid cloud provider");
  expect(() => requirePlan({ tokenSource: "none" })).toThrow("not signed in");
});

test("stops at the limit and on paid extra usage", () => {
  requireWithinPlan({ status: "allowed_warning", rateLimitType: "five_hour" });
  expect(() => requireWithinPlan({ status: "rejected", resetsAt: 1798700000 })).toThrow(
    "limit is reached",
  );
  expect(() => requireWithinPlan({ status: "allowed", isUsingOverage: true })).toThrow(
    "paid extra usage",
  );
});

test("a lost conversation is replaced by the recent answers", () => {
  const turn = {
    id: "1",
    spaceId: "s",
    status: "done" as const,
    steps: [],
    cards: [],
    sources: [],
    error: null,
    planLimit: null,
    usage: null,
    attachments: [],
    about: [],
    workers: [],
    startedAt: null,
    finishedAt: null,
  };
  expect(earlier([])).toBeNull();
  const text = earlier([
    { ...turn, question: "Hands?", answer: "Boxes." },
    { ...turn, question: "Lost", answer: "" },
  ]);
  expect(text).toContain("User: Hands?\nYou: Boxes.");
  expect(text).not.toContain("Lost");
});

// Starts the real Claude Code program, with a key set and no login.
test("the real program ignores an API key and reports the missing login", async () => {
  const home = mkdtempSync(join(tmpdir(), "co-bench-claude-"));
  const before = { ...process.env };
  Object.assign(process.env, {
    CLAUDE_CONFIG_DIR: home,
    HOME: home,
    USERPROFILE: home,
    ANTHROPIC_API_KEY: "sk-ant-not-real",
  });
  try {
    const status = await claude(home).login();
    expect(status).toEqual({ ok: false, reason: expect.stringContaining("not signed in") });
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
    rmSync(home, { recursive: true, force: true });
  }
}, 60_000);

test("a question never runs one of Claude Code's own commands", () => {
  const last = (question: string, skill: string | null) =>
    content({ question, skill, attachments: [], about: [] }, ["Before"]).at(-1);
  expect(last("/clear", null)).toEqual({ type: "text", text: "The user wrote: /clear" });
  expect(last("hands", "deep-research")).toEqual({
    type: "text",
    text: "/co-bench:deep-research hands",
  });
});
