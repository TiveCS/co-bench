import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Store } from "./store.ts";

/** Something in `.env` is wrong, so Co-Bench must not start. */
export class AccessError extends Error {}

export type Access = {
  /** Where the user opens Co-Bench from other devices. */
  address: URL | null;
  /** Null when only this computer can reach Co-Bench. */
  password: string | null;
};

const SHORTEST = 12;
const SIGNED_IN_DAYS = 30;
const MINUTE = 60_000;
const FREE_TRIES = 5;
const LONGEST_WAIT = 15 * MINUTE;
/** Wrong tries from longer ago no longer count. */
const FORGET = 60 * MINUTE;
const MOST_VISITORS = 10_000;

/** Half a setup would open the library to everyone, so it is a mistake, never ignored. */
export function accessFrom(env: Record<string, string | undefined>): Access {
  const password = env.CO_BENCH_PASSWORD || null;
  const url = env.CO_BENCH_URL;
  if (password && password.length < SHORTEST)
    throw new AccessError(`CO_BENCH_PASSWORD needs at least ${SHORTEST} characters.`);
  if (!url) return { address: null, password };
  const address = URL.parse(url);
  if (address?.protocol !== "https:" || address.pathname !== "/")
    throw new AccessError(
      "CO_BENCH_URL must be only the https address, like https://bench.example.com",
    );
  if (!password)
    throw new AccessError(
      "CO_BENCH_URL opens Co-Bench to the internet. Set CO_BENCH_PASSWORD too, so only you can use it.",
    );
  return { address, password };
}

// Browsers only accept a "__Host-" cookie over https, and no other subdomain can set one.
const COOKIE = "co-bench";
const SAFE_COOKIE = `__Host-${COOKIE}`;

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Sent by the web server in front of Co-Bench. Only the last one is its own word, the rest can be made up. */
function visitor(req: Request): string {
  const from = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
  // One IPv6 home has endless addresses that share their first half.
  return from.includes(":") ? from.split(":").slice(0, 4).join(":") : from;
}

/** Lets one person in with a password. Without a password it is open, and only this computer may ask. */
export class Lock {
  #store: Store;
  #password: string | null;
  #tries = new Map<string, { wrong: number; until: number }>();

  constructor(store: Store, password: string | null) {
    this.#store = store;
    this.#password = password;
  }

  get on(): boolean {
    return this.#password !== null;
  }

  allows(req: Request): boolean {
    if (!this.on) return true;
    const key = this.#key(req);
    return key !== null && this.#store.isSignedIn(key);
  }

  /** Gives the cookie for this device, or why there is none. */
  signIn(req: Request, password: string): { cookie: string } | { error: string; status: number } {
    const who = visitor(req);
    const now = Date.now();
    const last = this.#tries.get(who);
    const before = last && last.until > now - FORGET ? last : undefined;
    if (before && before.until > now) {
      const minutes = Math.ceil((before.until - now) / MINUTE);
      return {
        error: `Too many wrong tries. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
        status: 429,
      };
    }
    if (this.#password === null || !timingSafeEqual(digest(password), digest(this.#password))) {
      const wrong = (before?.wrong ?? 0) + 1;
      const wait = wrong < FREE_TRIES ? 0 : MINUTE * 2 ** Math.min(wrong - FREE_TRIES, 10);
      // Set again, so the map stays in the order of the last try and the oldest leaves first.
      this.#tries.delete(who);
      this.#tries.set(who, { wrong, until: now + Math.min(wait, LONGEST_WAIT) });
      if (this.#tries.size > MOST_VISITORS)
        this.#tries.delete(this.#tries.keys().next().value ?? "");
      return { error: "That password is not right.", status: 403 };
    }
    this.#tries.delete(who);
    const token = randomBytes(32).toString("base64url");
    const until = new Date(now + SIGNED_IN_DAYS * 24 * 60 * MINUTE);
    this.#store.addSignIn(this.#hash(token), until);
    return { cookie: this.#cookie(req, token, SIGNED_IN_DAYS * 24 * 60 * 60) };
  }

  /** Ends it on the server too, so a copy of the cookie is worth nothing. */
  signOut(req: Request): string {
    const key = this.#key(req);
    if (key) this.#store.endSignIn(key);
    return this.#cookie(req, "", 0);
  }

  #key(req: Request): string | null {
    const cookies = new Bun.CookieMap(req.headers.get("cookie") ?? "");
    const token = cookies.get(SAFE_COOKIE) ?? cookies.get(COOKIE);
    return token ? this.#hash(token) : null;
  }

  /** Mixed with the password, so a new password signs every device out. */
  #hash(token: string): string {
    return createHmac("sha256", this.#password ?? "")
      .update(token)
      .digest("hex");
  }

  #cookie(req: Request, value: string, seconds: number): string {
    const safe = req.headers.get("origin")?.startsWith("https:");
    return `${safe ? SAFE_COOKIE : COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${safe ? "; Secure" : ""}`;
  }
}
