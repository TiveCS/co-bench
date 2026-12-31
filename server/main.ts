import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import page from "../web/index.html";
import { serve } from "./app.ts";
import { claude } from "./claude.ts";
import { readWeb } from "./reader.ts";
import { fromGitHub, Skills } from "./skills.ts";
import { standIn, standInFetcher, standInReader } from "./stand-in.ts";
import { Store } from "./store.ts";

const { values } = parseArgs({
  options: {
    data: { type: "string", default: join(homedir(), "Co-Bench") },
    port: { type: "string", default: "4747" },
    "stand-in": { type: "boolean", default: false },
    dev: { type: "boolean", default: false },
  },
});

// Sample answers never mix with the real library.
const data = values["stand-in"] ? join(values.data, "stand-in") : values.data;
const agentFolder = join(data, "agent");
mkdirSync(agentFolder, { recursive: true });

const server = serve({
  store: new Store(data),
  skills: new Skills(join(data, "skills"), values["stand-in"] ? standInFetcher : fromGitHub),
  port: Number(values.port),
  development: values.dev,
  page,
  ...(values["stand-in"]
    ? { agent: standIn(), reader: standInReader }
    : { agent: claude(agentFolder), reader: readWeb }),
});
console.log(`Co-Bench is running at ${server.url}\nYour library is in ${data}`);
