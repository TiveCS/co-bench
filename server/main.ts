import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import page from "../web/index.html";
import { serve } from "./app.ts";
import { claude } from "./claude.ts";
import { gemini } from "./gemini.ts";
import { both } from "./agent.ts";
import { type Access, AccessError, accessFrom } from "./lock.ts";
import { PcError, pcPort, reachesYouTube } from "./pc.ts";
import { lookAtWeb, readWeb } from "./reader.ts";
import { fromGitHub, Skills } from "./skills.ts";
import { standIn, standInFetcher, standInLook, standInReader } from "./stand-in.ts";
import { keepBackups, restore } from "./backup.ts";
import { type Bucket, bucketFrom, StorageError } from "./bucket.ts";
import { Store } from "./store.ts";
import { readTranscript } from "./youtube.ts";

const { values } = parseArgs({
  options: {
    data: { type: "string", default: process.env.CO_BENCH_DATA || join(homedir(), "Co-Bench") },
    restore: { type: "boolean", default: false },
    port: { type: "string", default: "4747" },
    "stand-in": { type: "boolean", default: false },
    dev: { type: "boolean", default: false },
  },
});

// Sample answers never mix with the real library.
const data = values["stand-in"] ? join(values.data, "stand-in") : values.data;
const fail = (error: unknown): never => {
  if (!(error instanceof StorageError || error instanceof AccessError || error instanceof PcError))
    throw error;
  console.error(error.message);
  process.exit(1);
};
let bucket: Bucket | null = null;
let access: Access | undefined;
let port: number | null = null;
try {
  access = accessFrom(process.env);
  port = pcPort(process.env);
  if (!values["stand-in"]) bucket = bucketFrom(process.env);
  if (values.restore) {
    if (!bucket) throw new StorageError("Set up S3 in your .env file before you restore.");
    const at = await restore(bucket, data);
    console.log(`Restored your library as it was on ${at.toLocaleString()}.`);
  }
} catch (error) {
  fail(error);
}
const agentFolder = join(data, "agent");
mkdirSync(agentFolder, { recursive: true });

const store = new Store(data, bucket);
const skillsFolder = join(data, "skills");
const server = serve({
  store,
  skills: new Skills(skillsFolder, values["stand-in"] ? standInFetcher : fromGitHub),
  port: Number(values.port),
  development: values.dev,
  access,
  page,
  ...(values["stand-in"]
    ? { agent: standIn(), reader: standInReader, look: standInLook }
    : {
        agent: both(claude(agentFolder), gemini(join(data, "gemini"))),
        reader: readWeb,
        look: lookAtWeb,
        ...(port && { pc: { connected: () => reachesYouTube(port), read: readTranscript } }),
      }),
});
if (bucket) {
  void store.files.sync();
  const stopBackups = keepBackups(store, store.files, skillsFolder);
  // A last backup before it stops. A second Ctrl+C stops at once.
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      console.log("Saving the last changes to S3. Press Ctrl+C again to stop now.");
      process.once(signal, () => process.exit(1));
      void Promise.all([store.files.stop(), stopBackups()]).finally(() => process.exit(0));
    });
}
console.log(
  `Co-Bench is running at ${access?.address ?? server.url}\nYour library is in ${data}${bucket ? `, and its files are in the S3 bucket ${bucket.name}` : ""}`,
);
