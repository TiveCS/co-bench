import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { PcError, pcPort } from "./pc.ts";

/** Matches the port in scripts/youtube-pc.ps1. */
export const PORT = 47470;
const MARK = "co-bench-youtube";

/**
 * The line for ~/.ssh/authorized_keys. This key opens one port on this server and can do nothing else: no terminal, no
 * other command, and no way from here to other computers.
 */
export function allow(key: string, script: string): string {
  const [type, body] = key.trim().split(/\s+/);
  if (type !== "ssh-ed25519" || !/^[A-Za-z0-9+/]{68}$/.test(body ?? ""))
    throw new PcError(
      "That is not the key. Copy the whole command that the script on your PC shows.",
    );
  if (/["'\\\n]/.test(script)) throw new PcError("The folder of Co-Bench has a quote in its name.");
  // Port 1 stands for nowhere, because this file has no word for "no address at all".
  return `restrict,port-forwarding,permitlisten="127.0.0.1:${PORT}",permitopen="127.0.0.1:1",command="exec /bin/sh '${script}'" ${type} ${body} ${MARK}`;
}

/** Puts the newest key in place of an older one, and leaves every other key alone. */
export const withKey = (file: string, line: string) =>
  [...file.split("\n").filter((l) => l.trim() && !l.trimEnd().endsWith(` ${MARK}`)), line, ""].join(
    "\n",
  );

function letIn(key: string) {
  const folder = join(homedir(), ".ssh");
  const file = join(folder, "authorized_keys");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const line = allow(key, resolve(import.meta.dir, "../scripts/pc-line.sh"));
  writeFileSync(file, withKey(existsSync(file) ? readFileSync(file, "utf8") : "", line));
  chmodSync(file, 0o600);
  // Bun has read .env already, so this only adds the setting when it is not there.
  if (!pcPort(process.env)) {
    const env = resolve(import.meta.dir, "../.env");
    appendFileSync(
      env,
      `\n# Videos are read through your PC. See "YouTube on a server" in the README.\nCO_BENCH_PC_PORT=${PORT}\n`,
      { mode: 0o600 },
    );
  }
  console.log(
    `Done. Your PC can now connect as "${userInfo().username}", only for YouTube.\n` +
      "1. Go back to your PC and press Enter in the script.\n" +
      "2. Start Co-Bench again here.",
  );
}

if (import.meta.main)
  try {
    letIn(process.argv.slice(2).join(" "));
  } catch (error) {
    if (!(error instanceof PcError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
