import { S3Client } from "bun";

/** The few things Co-Bench needs from S3 storage. `read` and `savedAt` give null when there is no such file. */
export type Bucket = {
  name: string;
  write: (key: string, body: Uint8Array | Blob | string) => Promise<void>;
  read: (key: string) => Promise<Uint8Array | null>;
  size: (key: string) => Promise<number | null>;
  savedAt: (key: string) => Promise<Date | null>;
  remove: (key: string) => Promise<void>;
};

export class StorageError extends Error {}

const NAMES = ["ENDPOINT", "BUCKET", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY"] as const;
const variable = (name: string) => `CO_BENCH_S3_${name}`;

const QUICK = 30_000;
const SLOW = 10 * 60_000;

function explain(error: unknown, bucket: string): StorageError {
  const code = (error as { code?: string }).code ?? "";
  if (/^(InvalidAccessKeyId|SignatureDoesNotMatch|AccessDenied|Forbidden)$/.test(code))
    return new StorageError(`S3 refused the keys for "${bucket}". Check them in your .env file.`);
  if (code === "NoSuchBucket")
    return new StorageError(`S3 has no bucket named "${bucket}". Make it first, or fix the name.`);
  return new StorageError(
    `S3 cannot be reached (${code || (error instanceof Error ? error.message : "no answer")}).`,
  );
}

/** Null when S3 is not set up, so files stay on this computer. Half a setup is a mistake, never ignored. */
export function bucketFrom(env: Record<string, string | undefined>): Bucket | null {
  const missing = NAMES.filter((name) => !env[variable(name)]);
  if (missing.length === NAMES.length) return null;
  if (missing.length)
    throw new StorageError(`S3 is only half set up. Add ${missing.map(variable).join(" and ")}.`);
  const get = (name: string) => env[variable(name)];
  const name = get("BUCKET")!;
  const client = new S3Client({
    endpoint: get("ENDPOINT"),
    bucket: name,
    accessKeyId: get("ACCESS_KEY_ID"),
    secretAccessKey: get("SECRET_ACCESS_KEY"),
    region: get("REGION") ?? "auto",
  });
  const prefix = get("PREFIX")?.replace(/^\/+|\/+$/g, "");
  const at = (key: string) => (prefix ? `${prefix}/${key}` : key);

  /** Storage that hangs would hold up everything after it. */
  async function call<T>(work: Promise<T>, limit: number): Promise<T> {
    let timer: Timer | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(), { code: "Timeout" })), limit);
    });
    try {
      return await Promise.race([work, late]);
    } catch (error) {
      throw (error as { code?: string }).code === "NoSuchKey" ? error : explain(error, name);
    } finally {
      clearTimeout(timer);
    }
  }
  const orNull = async <T>(work: Promise<T>): Promise<T | null> => {
    try {
      return await work;
    } catch (error) {
      if (error instanceof StorageError) throw error;
      return null;
    }
  };
  return {
    name,
    // Cloudflare R2 compresses text on the way out and then gives no size, so nothing is marked as text.
    write: async (key, body) =>
      void (await call(
        client.write(at(key), body as Blob, { type: "application/octet-stream" }),
        SLOW,
      )),
    read: (key) => orNull(call(client.file(at(key)).bytes(), QUICK)),
    size: async (key) => (await orNull(call(client.stat(at(key)), QUICK)))?.size ?? null,
    savedAt: async (key) => (await orNull(call(client.stat(at(key)), QUICK)))?.lastModified ?? null,
    remove: (key) => call(client.delete(at(key)), QUICK),
  };
}
