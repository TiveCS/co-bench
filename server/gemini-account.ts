import { mkdirSync } from "node:fs";
import { z } from "zod";
import type { PlanLimit } from "../shared/types.ts";
import { AgentError } from "./agent.ts";
import { geminiEnv, openRun } from "./gemini-home.ts";

const Usage = z.object({
  command: z.object({
    data: z.object({
      groups: z.array(
        z.object({
          name: z.string(),
          buckets: z.array(
            z.object({
              name: z.string(),
              window: z.string().nullish(),
              disabled: z.boolean().nullish(),
              /** How much is left, from 0 to 1. */
              remaining_fraction: z.number().nullish(),
              reset_time: z.string().nullish(),
            }),
          ),
        }),
      ),
    }),
  }),
});
const WINDOWS: Record<string, string> = { "5h": "5 hours", weekly: "Week" };

/** Google counts what is left, and Co-Bench shows what is used, as for Claude. */
export function geminiLimits(json: unknown): PlanLimit[] | null {
  const parsed = Usage.safeParse(json);
  if (!parsed.success) return null;
  const limits = parsed.data.command.data.groups
    // The plan has limits for other companies' models too, and Co-Bench never uses those.
    .filter((g) => /gemini/i.test(g.name))
    .flatMap((g) => g.buckets)
    .flatMap((b) =>
      b.disabled || typeof b.remaining_fraction !== "number"
        ? []
        : {
            label: WINDOWS[b.window ?? ""] ?? b.name,
            // 100 means used up, so a little that is left must not round up to it.
            usedPercent: Math.min(
              Math.round((1 - b.remaining_fraction) * 100),
              b.remaining_fraction > 0 ? 99 : 100,
            ),
            resetsAt: b.reset_time ?? null,
          },
    );
  return limits.length ? limits : null;
}

const PATIENCE = 20_000;

/** Null when Google does not say. Asking uses nothing from the plan. */
export async function readLimits(
  program: string,
  base: string,
  { more = {}, env = {} }: { more?: object; env?: Record<string, string> },
): Promise<PlanLimit[] | null> {
  const run = await openRun(base, "Say nothing.", null, more);
  const agy = Bun.spawn([program, "usage", "--json"], {
    cwd: run.folder,
    env: { ...geminiEnv(run.home), ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    timeout: PATIENCE,
  });
  try {
    return geminiLimits(JSON.parse(await new Response(agy.stdout).text()));
  } catch {
    return null;
  } finally {
    agy.kill();
    await agy.exited;
    await run.end();
  }
}

/** The limit that holds everything back. When two are used up, the later reset counts. */
export const fullUntil = (limits: PlanLimit[] | null) =>
  (limits ?? [])
    .filter((l) => l.usedPercent >= 100)
    .flatMap((l) => l.resetsAt ?? [])
    .toSorted((a, b) => Date.parse(a) - Date.parse(b))
    .at(-1) ?? null;

const OPEN_FOR = 15 * 60_000;
const LINK = /https:\/\/accounts\.google\.com\/\S+/;

/**
 * Google's own program signs in, and Co-Bench only passes on its link and the code. One sign-in is open at a time, and
 * asking again gives the same link, because a phone may reload the page while the user is at Google.
 */
export class GeminiSignIn {
  #open: {
    agy: Bun.Subprocess<"pipe", "pipe", "ignore">;
    link: Promise<string>;
    said: string;
  } | null = null;
  #base: string;
  #env: Record<string, string>;

  constructor(base: string, env: Record<string, string>) {
    this.#base = base;
    this.#env = env;
  }

  start(program: string): Promise<string> {
    if (this.#open) return this.#open.link;
    mkdirSync(this.#base, { recursive: true, mode: 0o700 });
    const agy = Bun.spawn([program, "acp", "--login", "--disable-telemetry"], {
      cwd: this.#base,
      env: { ...geminiEnv(this.#base), ...this.#env },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
      timeout: OPEN_FOR,
    });
    const link = Promise.withResolvers<string>();
    link.promise.catch(() => {});
    const open = { agy, link: link.promise, said: "" };
    this.#open = open;
    void (async () => {
      for await (const chunk of agy.stdout.pipeThrough(new TextDecoderStream())) {
        open.said += chunk;
        // The link counts only once its whole line is there.
        const found = LINK.exec(open.said.slice(0, open.said.lastIndexOf("\n")));
        if (found) link.resolve(found[0]);
      }
      link.reject(new AgentError("Google's sign-in did not start. Try again in a minute."));
      if (this.#open === open) this.#open = null;
    })();
    return link.promise;
  }

  /** A code works once, so after a wrong one the next start gives a new link. */
  async finish(code: string) {
    const open = this.#open;
    if (!open) throw new AgentError("This sign-in is over. Open Google again for a new code.");
    open.agy.stdin.write(`${code.trim()}\n`);
    await open.agy.stdin.flush();
    const late = setTimeout(() => open.agy.kill(), PATIENCE);
    const exit = await open.agy.exited;
    clearTimeout(late);
    if (this.#open === open) this.#open = null;
    if (exit === 0) return;
    throw new AgentError(
      /invalid_grant|invalid_request|state|malformed/i.test(open.said.split("log in:").at(-1) ?? "")
        ? "Google did not accept that code. Open Google again and copy the new one."
        : "Co-Bench could not reach Google to finish. Open Google again for a new code.",
    );
  }

  stop() {
    this.#open?.agy.kill();
    this.#open = null;
  }
}

export async function signOutOfGemini(program: string, base: string, env: Record<string, string>) {
  const agy = Bun.spawn([program, "logout"], {
    cwd: base,
    env: { ...geminiEnv(base), ...env },
    stdio: ["ignore", "ignore", "ignore"],
    timeout: PATIENCE,
  });
  if ((await agy.exited) !== 0) throw new AgentError("Signing out did not work. Try again.");
}
