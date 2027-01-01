import { connect, type Socket } from "node:net";
import { connect as secure } from "node:tls";

// YouTube turns servers in data centers away, but not a computer at home. That computer keeps an SSH line open to the
// server, and the line ends at this port. See scripts/youtube-pc.ps1 and server/let-pc-in.ts.
const YOUTUBE = "www.youtube.com";

export class PcError extends Error {}

/** The port of the line to the user's PC, or null when videos are fetched from here. */
export function pcPort(env: Record<string, string | undefined>): number | null {
  const given = env.CO_BENCH_PC_PORT?.trim();
  if (!given) return null;
  const port = Number(given);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new PcError("CO_BENCH_PC_PORT in .env must be a number from 1024 to 65535.");
  return port;
}

/**
 * Whether YouTube answers through the PC. An open port is not enough: after a PC falls asleep, its line looks open here
 * for a while.
 */
export function reachesYouTube(port: number, patience = 10_000): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const line = connect(port, "127.0.0.1");
  const timer = setTimeout(() => resolve(false), patience);
  line.on("error", () => resolve(false)).on("close", () => resolve(false));
  const ask = async () => {
    if (!(await askFor(line, YOUTUBE))) return resolve(false);
    secure({ socket: line, servername: YOUTUBE })
      .on("secureConnect", () => resolve(true))
      .on("error", () => resolve(false));
  };
  void ask();
  return promise.finally(() => {
    clearTimeout(timer);
    line.destroy();
  });
}

/** The SOCKS5 words that open a connection to a website, as in RFC 1928. */
async function askFor(line: Socket, host: string): Promise<boolean> {
  const reply = () =>
    new Promise<Buffer>((done) => {
      line.once("data", done);
    });
  line.write(Uint8Array.of(5, 1, 0));
  if ((await reply())[1] !== 0) return false;
  line.write(Uint8Array.of(5, 1, 0, 3, host.length, ...Buffer.from(host), 1, 187));
  return (await reply())[1] === 0;
}
