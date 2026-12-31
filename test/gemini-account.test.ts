import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fullUntil, geminiLimits, GeminiSignIn, readLimits } from "../server/gemini-account.ts";
import { findAntigravity } from "../server/gemini-home.ts";
import { workerChoice } from "../server/workers.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-google-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const usage = (groups: object[]) => ({ command: { data: { groups } } });

test("Google says what is left, and Co-Bench shows what is used", () => {
  const limits = geminiLimits(
    usage([
      {
        name: "Gemini Models",
        buckets: [
          {
            name: "Five Hour Limit",
            window: "5h",
            remaining_fraction: 0,
            reset_time: "2027-01-01T03:00:00Z",
          },
          { name: "Weekly Limit", window: "weekly", remaining_fraction: 0.36 },
          { name: "Off", window: "5h", disabled: true, remaining_fraction: 0.3 },
          { name: "Unknown", window: "weekly" },
        ],
      },
      { name: "Claude and GPT models", buckets: [{ name: "Weekly Limit", remaining_fraction: 0 }] },
    ]),
  );
  expect(limits).toEqual([
    { label: "5 hours", usedPercent: 100, resetsAt: "2027-01-01T03:00:00Z" },
    { label: "Week", usedPercent: 64, resetsAt: null },
  ]);
  expect(fullUntil(limits)).toBe("2027-01-01T03:00:00Z");
  const almost = usage([{ name: "Gemini", buckets: [{ name: "Day", remaining_fraction: 0.004 }] }]);
  expect(geminiLimits(almost)).toEqual([{ label: "Day", usedPercent: 99, resetsAt: null }]);
  expect(geminiLimits({ error: "not signed in" })).toBeNull();
  expect(geminiLimits(usage([]))).toBeNull();
});

test("with two full limits, the later reset counts", () => {
  const full = (resetsAt: string) => ({ label: "x", usedPercent: 100, resetsAt });
  expect(fullUntil([full("2027-01-04T00:00:00Z"), full("2027-01-01T00:00:00Z")])).toBe(
    "2027-01-04T00:00:00Z",
  );
  expect(fullUntil([{ label: "x", usedPercent: 99, resetsAt: "2027-01-01T00:00:00Z" }])).toBeNull();
});

test("workers use the plan that answers the chat, unless the user set a Gemini model", () => {
  const gemini = { model: "gemini-4-neon", effort: "high" as const };
  const claude = { model: null, effort: null };
  const settings = (model: string | null) => ({ max: 2, model, effort: null });
  expect(workerChoice(gemini, settings(null))).toEqual({
    model: "gemini-4-neon",
    effort: "medium",
  });
  expect(workerChoice(gemini, settings("opus")).model).toBe("gemini-4-neon");
  expect(workerChoice(gemini, settings("gemini-3.8-flash")).model).toBe("gemini-3.8-flash");
  expect(workerChoice(claude, settings("gemini-3.8-flash")).model).toBe("gemini-3.8-flash");
  expect(workerChoice(claude, settings(null))).toEqual({ model: "sonnet", effort: "medium" });
  expect(workerChoice(claude, settings("opus"), "haiku")).toEqual({ model: "haiku", effort: null });
});

/** Prints and reads the same as Google's program, which a test cannot sign in with. */
async function pretendProgram() {
  const path = join(dir, "agy");
  await Bun.write(
    path,
    `#!${process.execPath}
console.log("Open this link in a browser to log in with Google:\\n\\n  https://accounts.google.com/o/oauth2/auth?state=" + process.pid + "\\n\\nThen paste the authorization code:");
for await (const code of console) {
  if (code === "right") process.exit(0);
  console.log("\\ncouldn't log in: token exchange failed: oauth2: \\"invalid_grant\\" \\"Malformed auth code.\\"");
  process.exit(1);
}`,
  );
  chmodSync(path, 0o755);
  return path;
}

test.skipIf(process.platform === "win32")(
  "a sign-in keeps its link until a code is used, and a wrong code asks for a new one",
  async () => {
    const program = await pretendProgram();
    const signIn = new GeminiSignIn(join(dir, "gemini"), {});
    const link = await signIn.start(program);
    expect(link).toStartWith("https://accounts.google.com/");
    // A phone that reloaded the page, or a second tab.
    expect(await signIn.start(program)).toBe(link);
    expect(signIn.finish("nonsense")).rejects.toThrow("did not accept that code");
    await signIn.finish("late").catch(() => {});
    expect(signIn.finish("right")).rejects.toThrow("sign-in is over");
    const next = await signIn.start(program);
    expect(next).not.toBe(link);
    await signIn.finish(" right ");
  },
);

test.skipIf(!findAntigravity() || process.platform !== "linux")(
  "the real Antigravity reports the plan's limits from a pretend Google",
  async () => {
    const google = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (req) =>
        Response.json(
          req.url.includes("retrieveUserQuotaSummary")
            ? {
                groups: [
                  {
                    displayName: "Gemini Models",
                    buckets: [
                      { displayName: "Five Hour Limit", window: "5h", remainingFraction: 0.58 },
                    ],
                  },
                ],
              }
            : req.url.includes("loadCodeAssist")
              ? { currentTier: { id: "standard-tier" }, cloudaicompanionProject: "pretend" }
              : {},
        ),
    });
    const login = join(dir, ".gemini", "antigravity-cli");
    mkdirSync(login, { recursive: true });
    const token = {
      access_token: "pretend",
      token_type: "Bearer",
      refresh_token: "pretend",
      expiry: "2099-01-01T00:00:00Z",
    };
    await Bun.write(
      join(login, "antigravity-oauth-token"),
      JSON.stringify({ token, auth_method: "consumer" }),
    );
    const env = {
      CLOUD_CODE_URL: google.url.origin,
      HTTPS_PROXY: "http://127.0.0.1:9",
      https_proxy: "http://127.0.0.1:9",
    };
    expect(await readLimits(findAntigravity()!, dir, { env })).toEqual([
      { label: "5 hours", usedPercent: 42, resetsAt: null },
    ]);
    expect(existsSync(join(login, "antigravity-oauth-token"))).toBe(true);
    await google.stop(true);
  },
  30_000,
);
