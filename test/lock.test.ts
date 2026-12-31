import { afterEach, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HTMLBundle } from "bun";
import { serve } from "../server/app.ts";
import { type Access, accessFrom } from "../server/lock.ts";
import { Skills } from "../server/skills.ts";
import { standIn, standInFetcher, standInLook, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";

const PASSWORD = "a-long-password-1";
const HOST = "bench.example.com";
const stops: (() => unknown)[] = [];
afterEach(async () => {
  setSystemTime();
  for (const stop of stops.splice(0)) await stop();
});

function start(access?: Access, dir = mkdtempSync(join(tmpdir(), "co-bench-lock-"))) {
  const server = serve({
    store: new Store(dir),
    skills: new Skills(join(dir, "skills"), standInFetcher),
    agent: standIn(0),
    reader: standInReader,
    look: standInLook,
    page: new Response("page") as unknown as HTMLBundle,
    port: 0,
    access,
  });
  stops.push(() => server.stop(true));
  /** A request as it arrives through the web server in front. */
  const call = (path: string, { headers, ...init }: RequestInit = {}) =>
    fetch(new URL(path, server.url), {
      ...init,
      headers: { host: HOST, "x-forwarded-for": "203.0.113.7", ...(headers as object) },
    });
  const signIn = (password: string, headers: Record<string, string> = {}) =>
    call("/api/session", {
      method: "POST",
      headers: { origin: `https://${HOST}`, ...headers },
      body: JSON.stringify({ password }),
    });
  return { server, call, signIn, dir };
}
const locked = (password = PASSWORD) =>
  accessFrom({ CO_BENCH_URL: `https://${HOST}`, CO_BENCH_PASSWORD: password });
const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;

test("half or unsafe settings never start", () => {
  expect(() => accessFrom({ CO_BENCH_URL: "https://bench.example.com" })).toThrow("PASSWORD too");
  expect(() => accessFrom({ CO_BENCH_PASSWORD: "short" })).toThrow("at least 12");
  for (const url of ["http://bench.example.com", "bench.example.com", "https://example.com/bench"])
    expect(() => accessFrom({ CO_BENCH_URL: url, CO_BENCH_PASSWORD: PASSWORD })).toThrow("https");
  expect(accessFrom({ CO_BENCH_URL: "", CO_BENCH_PASSWORD: "" })).toEqual({
    address: null,
    password: null,
  });
});

test("nothing in the library answers without the password", async () => {
  const { call } = start(locked());
  const app = readFileSync(join(import.meta.dir, "../server/app.ts"), "utf8");
  const paths = [...app.matchAll(/^ {6}"(\/api\/[^"]+)"/gm)].map((m) => m[1]!);
  expect(paths.length).toBeGreaterThan(30);
  const open = [];
  for (const path of paths)
    for (const method of ["GET", "POST"])
      for (const headers of [
        {},
        { host: "localhost" },
        { cookie: "__Host-co-bench=guess" },
      ] as Record<string, string>[]) {
        const res = await call(path.replace(/:\w+/g, "1"), { method, headers });
        if (![401, 403, 404].includes(res.status)) open.push(`${method} ${path}`);
        // A real route says 401. 404 is only for a method it does not have.
        if (res.status === 404 && method === "GET" && app.includes(`"${path}": { GET`))
          open.push(`${method} ${path}`);
      }
  expect([...new Set(open)].toSorted()).toEqual(["GET /api/session", "POST /api/session/end"]);
});

test("the password opens it, and signing out ends that device on the server", async () => {
  const { call, signIn } = start(locked());
  const wrong = await signIn("not-the-password");
  expect([wrong.status, wrong.headers.get("set-cookie")]).toEqual([403, null]);

  const res = await signIn(PASSWORD);
  expect(res.headers.get("set-cookie")).toMatch(
    /^__Host-co-bench=.+; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Strict; Secure$/,
  );
  const phone = { cookie: cookieOf(res) };
  const laptop = { cookie: cookieOf(await signIn(PASSWORD)) };
  const spaces = await call("/api/spaces", { headers: phone });
  expect([spaces.status, spaces.headers.get("cache-control")]).toEqual([200, "private, no-store"]);

  await call("/api/session/end", { method: "POST", headers: phone });
  expect((await call("/api/spaces", { headers: phone })).status).toBe(401);
  expect((await call("/api/spaces", { headers: laptop })).status).toBe(200);
});

test("a device stays signed in for 30 days and over a restart, until the password changes", async () => {
  const first = start(locked());
  const headers = { cookie: cookieOf(await first.signIn(PASSWORD)) };
  const again = start(locked(), first.dir);
  expect((await again.call("/api/spaces", { headers })).status).toBe(200);
  const changed = start(locked("another-long-password"), first.dir);
  expect((await changed.call("/api/spaces", { headers })).status).toBe(401);
  setSystemTime(new Date(Date.now() + 31 * 86_400_000));
  expect((await again.call("/api/spaces", { headers })).status).toBe(401);
});

test("someone guessing has to wait, and cannot lock the owner out", async () => {
  const { signIn } = start(locked());
  // The first address is made up by the visitor. The last one comes from the web server.
  const guess = (n: number) =>
    signIn("wrong-password", { "x-forwarded-for": `10.0.0.${n}, 198.51.100.9` });
  const all = await Promise.all(Array.from({ length: 20 }, (_, n) => guess(n)));
  expect(all.filter((r) => r.status === 403)).toHaveLength(5);
  expect(all.filter((r) => r.status === 429)).toHaveLength(15);
  const right = await signIn(PASSWORD, { "x-forwarded-for": "198.51.100.9" });
  expect([right.status, await right.json()]).toEqual([
    429,
    { error: "Too many wrong tries. Try again in 1 minute." },
  ]);
  expect((await signIn(PASSWORD)).status).toBe(204);
  setSystemTime(new Date(Date.now() + 61_000));
  expect((await signIn(PASSWORD, { "x-forwarded-for": "198.51.100.9" })).status).toBe(204);
});

test("other websites and other addresses are refused, even with the cookie", async () => {
  const { call, signIn } = start(locked());
  const cookie = cookieOf(await signIn(PASSWORD));
  for (const headers of [
    { cookie, origin: "https://evil.example.com" },
    { cookie, origin: `http://${HOST}` },
    { cookie, host: "evil.example.com" },
  ] as Record<string, string>[])
    expect((await call("/api/spaces", { headers })).status).toBe(403);
});

test("without a password, nothing that came through a web server is answered", async () => {
  const { server, call } = start();
  expect((await fetch(new URL("/api/spaces", server.url))).status).toBe(200);
  const host = server.url.host;
  const res = await call("/api/spaces", { headers: { host } });
  expect(res.status).toBe(403);
  expect(((await res.json()) as { error: string }).error).toContain("no password yet");
});
