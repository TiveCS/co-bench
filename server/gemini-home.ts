import { existsSync, rmSync } from "node:fs";
import { mkdir, readdir, rm, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { planOnlyEnv } from "./plan-guard.ts";

/** Where Google's Antigravity CLI is, or null when it is not installed. */
export function findAntigravity(): string | null {
  const places = [
    process.env.CO_BENCH_AGY,
    Bun.which("agy"),
    join(homedir(), ".local", "bin", "agy"),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "agy", "bin", "agy.exe"),
  ];
  return places.find((p) => p && existsSync(p)) ?? null;
}

export const INSTALL =
  process.platform === "win32"
    ? "irm https://antigravity.google/cli/install.ps1 | iex"
    : "curl -fsSL https://antigravity.google/cli/install.sh | bash";

const inside = (home: string) => join(home, ".gemini", "antigravity-cli");

/**
 * Antigravity gets a home folder of its own, so none of the user's own settings, tools or keys reach it. An API key
 * or a cloud project would be paid by use, and only the user's Google plan may be spent.
 */
export function geminiEnv(home: string): Record<string, string> {
  const plan = Object.entries(planOnlyEnv(process.env)).filter(
    ([name]) => !/^(GEMINI|GOOGLE|GCLOUD|CLOUDSDK|AGY|ANTIGRAVITY)/i.test(name),
  );
  return {
    ...Object.fromEntries(plan),
    HOME: home,
    USERPROFILE: home,
    AGY_CLI_DISABLE_AUTO_UPDATE: "true",
    // Signing in over SSH can find a keyring that Co-Bench cannot reach later. A file works for both.
    ...(process.platform === "linux" && {
      DBUS_SESSION_BUS_ADDRESS: "disabled:",
      XDG_RUNTIME_DIR: home,
    }),
  };
}

const TOOLS = "library";
export const AGENT = "co-bench";

/** The only place that decides what Gemini may do: Co-Bench's own tools, and a web search. */
const settings = {
  // Never go on with paid credits when the plan runs out.
  useG1Credits: false,
  enableTelemetry: false,
  permissions: {
    allow: [`mcp(${TOOLS}/*)`],
    deny: ["command(*)", "read_file(*)", "write_file(*)", "execute_url(*)", "download_url(*)"],
  },
};

export type Run = {
  home: string;
  folder: string;
  log: string;
  end: () => Promise<void>;
};

/** A home for one answer. Two spaces can answer at the same time, and nothing of the conversation stays behind. */
export async function openRun(
  base: string,
  prompt: string,
  server: { url: string; key: string; tools: string[] } | null,
  more: object = {},
): Promise<Run> {
  const home = join(base, "runs", crypto.randomUUID());
  const folder = join(home, "empty");
  const config = join(home, ".gemini", "config");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await mkdir(join(config, "agents"), { recursive: true });
  await mkdir(inside(home), { recursive: true });
  // The login stays in one place. On Windows and a Mac the system keeps it, so there is nothing to link.
  const login = await readdir(inside(base)).catch(() => []);
  for (const name of login.filter((n) => n.startsWith("antigravity-oauth-token")))
    await symlink(join(inside(base), name), join(inside(home), name));
  await Bun.write(join(inside(home), "settings.json"), JSON.stringify({ ...settings, ...more }));
  if (server)
    await Bun.write(
      join(config, "mcp_config.json"),
      JSON.stringify({
        mcpServers: {
          [TOOLS]: {
            serverUrl: server.url,
            headers: { Authorization: `Bearer ${server.key}` },
            timeoutSeconds: 600,
            // Without this it would have to read each tool's description from a file, and it cannot read files.
            tools: Object.fromEntries(server.tools.map((name) => [name, { eager: true }])),
          },
        },
      }),
    );
  await Bun.write(
    join(config, "agents", `${AGENT}.md`),
    `---
name: ${AGENT}
description: The agent of Co-Bench
tools: ["search_web"]
excludeDefaultComponents: true
mainAgent: true
subagent: false
commandExecutionPolicy: "off"
---

${prompt}
`,
  );
  return {
    home,
    folder,
    log: join(home, "agy.log"),
    end: () => rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  };
}

/** A crash can leave runs behind. It ends before the first run starts, or it would delete that one too. */
export function clearRuns(base: string) {
  try {
    rmSync(join(base, "runs"), { recursive: true, force: true });
  } catch (error) {
    // Windows keeps files that a program still has open. The next start tries again.
    console.error(error);
  }
}
