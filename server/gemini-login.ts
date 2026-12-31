import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { findAntigravity, geminiEnv } from "./gemini-home.ts";

// Run with `bun run gemini`. Works over SSH: it prints a link to open anywhere, and asks for the code.
const base = join(process.env.CO_BENCH_DATA || join(homedir(), "Co-Bench"), "gemini");
const program = findAntigravity();
if (!program) {
  console.error(
    process.platform === "win32"
      ? "First install Google's Antigravity CLI. In PowerShell, run:\n\n  irm https://antigravity.google/cli/install.ps1 | iex\n\nThen run this again."
      : "First install Google's Antigravity CLI:\n\n  curl -fsSL https://antigravity.google/cli/install.sh | bash\n\nThen run this again.",
  );
  process.exit(1);
}
mkdirSync(base, { recursive: true, mode: 0o700 });
const login = Bun.spawn([program, "acp", "--login", "--disable-telemetry"], {
  cwd: base,
  env: geminiEnv(base),
  stdio: ["inherit", "inherit", "inherit"],
});
process.exit(await login.exited);
