import { MAX_FOLDER, MAX_LABEL } from "../shared/folders.ts";
import { dirname, join } from "node:path";
import type { HTMLBundle } from "bun";
import { SPACE_PURPOSES } from "../shared/space-purpose.ts";
import { z } from "zod";
import { MAX_WHY, ReviewInput } from "../shared/cards.ts";
import { judge, ReplyInput } from "../shared/exercises.ts";
import { checkWriting, strokesOf } from "./strokes.ts";
import {
  EFFORTS,
  MAX_FACT,
  MAX_RULES,
  MAX_SUBJECTS,
  MAX_WAITING,
  MAX_WORKERS,
  type GeminiStatus,
  type Session,
  type Space,
  type SpaceView,
  TRANSCRIPT_LANGUAGES,
} from "../shared/types.ts";
import { addFile, addLink, linkIn } from "./adding.ts";
import { type Agent, AgentError } from "./agent.ts";
import { LibraryTools } from "./library-tools.ts";
import { type Access, Lock } from "./lock.ts";
import { isPdf } from "./pdf.ts";
import type { Look, Reader } from "./reader.ts";
import { PlanEdit, PlanError, PlanInput } from "../shared/plans.ts";
import { applyEdits, Edit, NewTable, TableError } from "../shared/tables.ts";
import { JOB_STATUSES } from "../shared/jobs.ts";
import { isZone, ScheduleInput } from "../shared/schedule.ts";
import { SkillError, type Skills } from "./skills.ts";
import type { Image, Store } from "./store.ts";
import {
  MAX_BYTES,
  MAX_FILES,
  MAX_RECORDING,
  readUpload,
  type Upload,
  UploadError,
} from "./uploads.ts";
import { fetchAgain, type Pc, Transcripts } from "./transcripts.ts";
import { Turns } from "./turns.ts";

type Config = {
  store: Store;
  agent: Agent;
  reader: Reader;
  look: Look;
  skills: Skills;
  /** Set when videos are read through the user's PC. */
  pc?: Pc;
  page: HTMLBundle;
  port: number;
  access?: Access;
  development?: boolean;
};

const JAPANESE_FONT = dirname(
  Bun.resolveSync("@fontsource-variable/noto-sans-jp/index.css", import.meta.dir),
);

/** Often enough that no web server in between ends a quiet connection. */
const BEAT = 20_000;

/** Only a web server in front of Co-Bench adds these. */
const FORWARDED = ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-real-ip"];

const WEEK = 7 * 24 * 60 * 60 * 1000;

const FactKey = z.object({ topic: z.string().min(1), everywhere: z.boolean() });
const FactInput = FactKey.extend({ text: z.string().trim().min(1).max(MAX_FACT) });

const LinkEdit = z.object({ other: z.string(), removed: z.boolean() });
const LabelInput = z.object({
  ids: z.array(z.string()).min(1).max(10_000),
  label: z.string().trim().min(1).max(MAX_LABEL),
  on: z.boolean(),
});
const MoveInput = z.object({
  ids: z.array(z.string()).min(1).max(10_000),
  folder: z.string().trim().min(1).max(MAX_FOLDER).nullable(),
});
const DismissInput = z.object({ ids: z.array(z.string()).min(1), dismissed: z.boolean() });
const SpaceInput = z.object({
  name: z.string().trim().min(1).max(60),
  purpose: z.enum(SPACE_PURPOSES),
});
const NewPlanInput = z.object({ goal: PlanInput.goal });
const PlanEditsInput = z.object({ edits: z.array(PlanEdit).min(1).max(100) });
const SettleInput = z.object({ use: z.enum(["new", "old"]) });
const AskedInput = z.object({ id: z.string() });
const TickInput = z.object({ id: z.string(), done: z.boolean() });
const ShelfInput = z.object({ ids: z.array(z.string()).min(1).max(10_000), on: z.boolean() });
const RulesInput = z.object({ rules: z.string().trim().max(MAX_RULES) });
const ModelName = z
  .string()
  .regex(/^[\w.[\]-]{1,80}$/)
  .nullable();
const WorkersInput = z.object({
  max: z.number().int().min(0).max(MAX_WORKERS),
  model: ModelName,
  effort: z.enum(EFFORTS).nullable(),
});
const ChoiceInput = z.object({
  model: ModelName.default(null),
  effort: z.enum(EFFORTS).nullable().default(null),
});
/** They come as JSON, because the rest of the form holds files. */
const SubjectsInput = z
  .string()
  .default("[]")
  .transform((json, ctx) => {
    try {
      return JSON.parse(json) as unknown;
    } catch {
      ctx.addIssue("Not JSON");
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(
        z.object({
          kind: z.enum(["source", "picture", "step", "text", "job", "answers", "self"]),
          title: z.string().min(1).max(300),
          sourceId: z.string().nullable(),
          picture: z.number().int().min(0).nullable(),
          text: z.string().max(12_000),
          self: z
            .object({
              taskId: z.string().max(60),
              result: ReviewInput.result,
              why: z.string().trim().max(MAX_WHY),
            })
            .optional(),
        }),
      )
      .max(MAX_SUBJECTS),
  );
const AskInput = ChoiceInput.extend({
  about: SubjectsInput,
  question: z.string().trim().max(20_000),
  skill: z.string().nullable().default(null),
});
const GEMINI_FRESH = 10 * 60_000;
const EditInput = z.object({
  about: SubjectsInput,
  id: z.string(),
  question: z.string().trim().max(20_000),
  keep: z.array(z.string()),
});
const SkillPractice = z.object({ skill: z.string().min(1).max(60) });
const CancelInput = z.object({ id: z.string(), canceled: z.boolean() });
const HoldInput = z.object({ id: z.string(), on: z.boolean() });
const SkillName = z.object({ name: z.string() });
const SkillInput = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1).max(1024),
  instructions: z.string().trim().min(1).max(50_000),
  isNew: z.boolean(),
});

const ZoneInput = z.object({ zone: z.string().max(60).refine(isZone) });
const JobChange = z.object({
  id: z.string(),
  status: z.enum(JOB_STATUSES),
  note: z.string().trim().max(300).nullable(),
});
const ScheduleForm = ScheduleInput.extend({
  choice: ChoiceInput,
  skill: z.string().nullable(),
  paused: z.boolean(),
}).partial({ skill: true, paused: true });
const ScheduleChange = ScheduleForm.partial();

const badSchedule = () =>
  Response.json({ error: "Say what it should do, and pick a day and a time." }, { status: 400 });
function trySchedule(save: () => unknown) {
  try {
    save();
    return new Response(null, { status: 204 });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}

const EditsInput = z.object({ edits: z.array(Edit).min(1).max(50) });
const UndoInput = z.object({ changes: z.array(z.string()).min(1).max(50) });
const badPlan = () => Response.json({ error: "That does not fit in a plan." }, { status: 400 });
const badTable = () =>
  Response.json({ error: "That could not be saved. Check what you filled in." }, { status: 400 });

const notFound = () => Response.json({ error: "Not found" }, { status: 404 });

const tooLate = () =>
  Response.json({ error: "This prompt is already being answered." }, { status: 409 });

/** `kept` are files that are already there and count for the limits too. */
async function readFiles(
  files: File[],
  kept: { size: number; mime: string | null }[] = [],
): Promise<Upload[] | Response> {
  const all = [...files, ...kept];
  try {
    if (all.length > MAX_FILES || all.reduce((sum, f) => sum + f.size, 0) > MAX_BYTES)
      throw new UploadError(`Send up to ${MAX_FILES} files and ${MAX_BYTES / 1e6} MB at a time.`);
    const uploads: Upload[] = [];
    for (const file of files) uploads.push(await readUpload(file));
    const heard = [...uploads, ...kept].some((f) => "mime" in f && f.mime);
    if (heard && all.reduce((sum, f) => sum + f.size, 0) > MAX_RECORDING)
      throw new UploadError(
        `With sound or video, send up to ${MAX_RECORDING / 1e6} MB at a time. That is the most Gemini takes.`,
      );
    return uploads;
  } catch (error) {
    if (!(error instanceof UploadError)) throw error;
    return Response.json({ error: error.message }, { status: 400 });
  }
}

/** A player asks for the part it needs, so the user can jump to any moment. */
function inParts(req: Request, bytes: Uint8Array, { headers }: { headers: HeadersInit }): Response {
  const [, from = "", to = ""] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "") ?? [];
  const all = { ...headers, "accept-ranges": "bytes" };
  if (!from && !to) return new Response(bytes as BodyInit, { headers: all });
  const start = from ? Number(from) : Math.max(0, bytes.length - Number(to));
  const end = from && to ? Math.min(Number(to), bytes.length - 1) : bytes.length - 1;
  if (start > end)
    return new Response(null, {
      status: 416,
      headers: { "content-range": `bytes */${bytes.length}` },
    });
  return new Response(bytes.subarray(start, end + 1) as BodyInit, {
    status: 206,
    headers: { ...all, "content-range": `bytes ${start}-${end}/${bytes.length}` },
  });
}

async function field(req: Request, name: string, max: number): Promise<string | null> {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const value = body?.[name];
  return typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null;
}

/** An AgentError carries words the user can act on. */
async function forUser(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await work());
  } catch (error) {
    if (!(error instanceof AgentError)) throw error;
    return Response.json({ error: error.message }, { status: 409 });
  }
}

/** Pictures come from the web. The sandbox keeps a crafted SVG from running as a page. */
const picture = ({ bytes, type }: Image) =>
  new Response(bytes as BodyInit, {
    headers: {
      "content-type": type,
      "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=31536000, immutable",
    },
  });

const refuse = (error: string) => Response.json({ error }, { status: 403 });

export function serve({
  store,
  agent,
  reader,
  look,
  skills,
  pc,
  page,
  port,
  access = { address: null, password: null },
  development = false,
}: Config) {
  const lock = new Lock(store, access.password);
  const turns = new Turns(store, agent, reader, look, skills);
  turns.schedules.start();
  const transcripts = pc && new Transcripts(store, pc, (event) => turns.publishEverywhere(event));
  if (transcripts) transcripts.start();
  else store.stopWaiting();

  /** Other websites open in the same browser must not reach this program, by any name for this computer. */
  const ours =
    <R extends Request>(handler: (req: R) => Response | Promise<Response>) =>
    (req: R) => {
      const { host } = new URL(req.url);
      const origin = req.headers.get("origin");
      const known = ["localhost", "127.0.0.1"].map(
        (name) => new URL(`http://${name}:${server.port}`),
      );
      if (access.address) known.push(access.address);
      if (!lock.on && FORWARDED.some((name) => req.headers.has(name)))
        return refuse(
          "Co-Bench has no password yet. Set CO_BENCH_URL and CO_BENCH_PASSWORD in its .env file, then start it again.",
        );
      if (
        !known.some((url) => url.host === host) ||
        (origin && !known.some((u) => u.origin === origin))
      )
        return refuse(
          "Co-Bench does not know this address. Set it as CO_BENCH_URL in its .env file.",
        );
      return handler(req);
    };

  /** For everything that shows or changes the library. */
  const local = <R extends Request>(handler: (req: R) => Response | Promise<Response>) =>
    ours(async (req: R) => {
      if (!lock.allows(req)) return Response.json({ error: "Sign in to go on." }, { status: 401 });
      const res = await handler(req);
      // Nothing between here and the user's browser may keep a copy.
      if (!res.headers.has("cache-control")) res.headers.set("cache-control", "private, no-store");
      return res;
    });

  /** Reads the input, does the work, and answers with the skills as they are now. */
  const withSkills = <T>(input: z.ZodType<T>, work: (value: T) => void | Promise<void>) =>
    local(async (req) => {
      const body = input.safeParse(await req.json().catch(() => null));
      if (!body.success)
        return Response.json({ error: "Fill in every field first." }, { status: 400 });
      return trySkills(async () => {
        await work(body.data);
        return { skills: skills.list(), markets: skills.markets() };
      });
    });

  const trySkills = async (work: () => Promise<unknown>) => {
    try {
      return Response.json(await work());
    } catch (error) {
      if (!(error instanceof SkillError)) throw error;
      return Response.json({ error: error.message }, { status: 400 });
    }
  };

  const inSpace = (
    handler: (
      space: Space,
      req: Bun.BunRequest,
      params: Record<string, string>,
    ) => Response | Promise<Response>,
  ) =>
    local((req: Bun.BunRequest) => {
      const params: Record<string, string> = req.params;
      const space = store.space(params.id);
      return space ? handler(space, req, params) : notFound();
    });

  // Each look starts a program, and every open tab asks. A login that failed is looked at again each time.
  let looked: { at: number; status: Promise<GeminiStatus> } | null = null;
  const geminiStatus = async () => {
    if (!looked || Date.now() - looked.at > GEMINI_FRESH)
      looked = { at: Date.now(), status: agent.gemini.status() };
    const status = await looked.status;
    if (status.state !== "ok") looked = null;
    return status;
  };

  /** Answers with the id of what it made or can take back. */
  const tryTable = (spaceId: string, save: () => string | null) => {
    try {
      const id = save();
      turns.publishTables(spaceId);
      return Response.json({ id });
    } catch (error) {
      if (!(error instanceof TableError)) throw error;
      return Response.json({ error: error.message }, { status: 409 });
    }
  };

  const tryPlan = (spaceId: string, save: () => string) => {
    try {
      const id = save();
      turns.publishPlans(spaceId);
      return Response.json({ id });
    } catch (error) {
      if (!(error instanceof PlanError)) throw error;
      return Response.json({ error: error.message }, { status: 409 });
    }
  };

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    development,
    routes: {
      "/": page,
      "/fonts/noto-sans-jp/*": {
        GET: ours(async (req) => {
          const name = new URL(req.url).pathname.replace("/fonts/noto-sans-jp/", "");
          const known = name === "index.css" || /^files\/[\w-]+\.woff2$/.test(name);
          const file = Bun.file(join(JAPANESE_FONT, name));
          return known && (await file.exists())
            ? new Response(file, { headers: { "cache-control": "max-age=604800" } })
            : notFound();
        }),
      },
      "/api/session": {
        GET: ours((req) =>
          Response.json({ locked: lock.on, signedIn: lock.allows(req) } satisfies Session, {
            headers: { "cache-control": "no-store" },
          }),
        ),
        POST: ours(async (req) => {
          const tried = lock.signIn(req, (await field(req, "password", 200)) ?? "");
          return "error" in tried
            ? Response.json({ error: tried.error }, { status: tried.status })
            : new Response(null, { status: 204, headers: { "set-cookie": tried.cookie } });
        }),
      },
      "/api/session/end": {
        POST: ours(
          (req) =>
            new Response(null, { status: 204, headers: { "set-cookie": lock.signOut(req) } }),
        ),
      },
      "/api/login": { GET: local(async () => Response.json(await agent.login())) },
      "/api/gemini": { GET: local(async () => Response.json(await geminiStatus())) },
      "/api/gemini/limits": { GET: local(async () => Response.json(await agent.gemini.limits())) },
      "/api/gemini/sign-in": {
        POST: local(() => forUser(async () => ({ link: await agent.gemini.startSignIn() }))),
      },
      "/api/gemini/sign-in/code": {
        POST: local(async (req) => {
          const code = await field(req, "code", 4000);
          if (!code || /[\r\n]/.test(code))
            return Response.json({ error: "Paste the code that Google shows." }, { status: 400 });
          return forUser(async () => {
            await agent.gemini.finishSignIn(code);
            looked = null;
            return geminiStatus();
          });
        }),
      },
      "/api/gemini/sign-out": {
        POST: local(() =>
          forUser(async () => {
            await agent.gemini.signOut();
            looked = null;
            return geminiStatus();
          }),
        ),
      },
      "/api/usage": {
        GET: local(() => Response.json(store.modelTotals(new Date(Date.now() - WEEK)))),
      },
      "/api/skills": {
        GET: local(() => Response.json({ skills: skills.list(), markets: skills.markets() })),
        POST: withSkills(SkillInput, ({ isNew, ...skill }) => skills.write(skill, isNew)),
      },
      "/api/skills/enable": {
        POST: withSkills(SkillName.extend({ enabled: z.boolean() }), ({ name, enabled }) =>
          skills.enable(name, enabled),
        ),
      },
      "/api/skills/remove": {
        POST: withSkills(SkillName, ({ name }) => skills.remove(name)),
      },
      "/api/skills/add": {
        POST: withSkills(z.object({ place: z.string(), path: z.string() }), ({ place, path }) =>
          skills.add(place, path),
        ),
      },
      "/api/skills/:name/text": {
        GET: local((req: Bun.BunRequest<"/api/skills/:name/text">) => {
          const text = skills.text(req.params.name);
          return text ? Response.json(text) : notFound();
        }),
      },
      "/api/markets/add": {
        POST: withSkills(z.object({ place: z.string() }), async ({ place }) =>
          skills.keepMarket((await skills.look(place, true)).place),
        ),
      },
      "/api/markets/remove": {
        POST: withSkills(z.object({ place: z.string() }), ({ place }) => skills.dropMarket(place)),
      },
      "/api/market": {
        GET: local((req) =>
          trySkills(() => skills.look(new URL(req.url).searchParams.get("place") ?? "")),
        ),
      },
      "/api/storage": { GET: local(() => Response.json(store.files.status())) },
      "/api/workers": {
        POST: local(async (req) => {
          const input = WorkersInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          store.setWorkerSettings(input.data);
          turns.workers.next();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces": {
        GET: local(() => Response.json(store.spaces())),
        POST: local(async (req) => {
          const made = SpaceInput.safeParse(await req.json().catch(() => null));
          return made.success
            ? Response.json(store.createSpace(made.data.name, made.data.purpose))
            : Response.json(
                { error: "Give the space a name of up to 60 characters, and pick what it is for." },
                { status: 400 },
              );
        }),
      },
      "/api/overview": { GET: local(() => Response.json(store.overview())) },
      "/api/search": {
        GET: local((req) =>
          Response.json(store.search(null, new URL(req.url).searchParams.get("q") ?? "", 50)),
        ),
      },
      "/api/spaces/deleted": { GET: local(() => Response.json(store.deletedSpaces())) },
      "/api/spaces/:id/delete": {
        POST: inSpace((space) => {
          turns.stop(space.id);
          turns.workers.stopAll(space.id);
          store.deleteSpace(space.id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/purpose": {
        POST: inSpace(async (space, req) => {
          const purpose = z.enum(SPACE_PURPOSES).safeParse(await field(req, "purpose", 20));
          if (!purpose.success)
            return Response.json({ error: "Pick a purpose from the list." }, { status: 400 });
          store.setPurpose(space.id, purpose.data);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/rules": {
        POST: inSpace(async (space, req) => {
          const input = RulesInput.safeParse(await req.json().catch(() => null));
          if (!input.success)
            return Response.json(
              { error: `Keep the rules under ${MAX_RULES.toLocaleString("en")} characters.` },
              { status: 400 },
            );
          store.setRules(space.id, input.data.rules);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/seen": {
        POST: inSpace((space) => {
          store.setSeen(space.id);
          turns.schedules.look();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/restore": {
        POST: inSpace((space) => {
          store.restoreSpace(space);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id": {
        GET: inSpace((space) =>
          Response.json({
            ...store.view(space),
            pc: transcripts?.status() ?? null,
          } satisfies SpaceView),
        ),
      },
      "/api/spaces/:id/ask": {
        POST: inSpace(async (space, req) => {
          if (!store.spaces().some((s) => s.id === space.id))
            return Response.json({ error: "This space was deleted." }, { status: 410 });
          const form = await req.formData().catch(() => null);
          const asked = AskInput.safeParse(form && Object.fromEntries(form));
          const files = form?.getAll("files").filter((f) => f instanceof File) ?? [];
          if (
            !asked.success ||
            (!asked.data.question && !files.length && !asked.data.about.length && !asked.data.skill)
          )
            return Response.json({ error: "Write a question first." }, { status: 400 });
          if (asked.data.skill && !skills.enabled().includes(asked.data.skill))
            return Response.json({ error: "That skill is turned off." }, { status: 400 });
          const attachments = await readFiles(files);
          if (attachments instanceof Response) return attachments;
          if (store.queue(space.id).waiting.length >= MAX_WAITING)
            return Response.json(
              { error: `Up to ${MAX_WAITING} prompts can wait. Cancel one first.` },
              { status: 409 },
            );
          const { question, about, skill, ...choice } = asked.data;
          return Response.json(turns.ask(space, { question, attachments, about, choice, skill }));
        }),
      },
      "/api/spaces/:id/queue/edit": {
        POST: inSpace(async (space, req) => {
          const form = await req.formData().catch(() => null);
          const edit = EditInput.safeParse(
            form && { ...Object.fromEntries(form), keep: form.getAll("keep") },
          );
          if (!edit.success) return notFound();
          const { id, question, about, keep } = edit.data;
          const waiting = store.queue(space.id).waiting.find((w) => w.id === id);
          const kept = (waiting?.attachments ?? []).filter((a) => keep.includes(a.id));
          const more = await readFiles(
            form?.getAll("files").filter((f) => f instanceof File) ?? [],
            kept,
          );
          if (more instanceof Response) return more;
          if (!question && !kept.length && !more.length && !about.length && !waiting?.skill)
            return Response.json({ error: "Write something, or cancel it." }, { status: 400 });
          return turns.edit(space.id, id, question, about, keep, more)
            ? new Response(null, { status: 204 })
            : tooLate();
        }),
      },
      "/api/spaces/:id/queue/cancel": {
        POST: inSpace(async (space, req) => {
          const input = CancelInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          return turns.cancel(space.id, input.data.id, input.data.canceled)
            ? new Response(null, { status: 204 })
            : tooLate();
        }),
      },
      "/api/spaces/:id/queue/hold": {
        POST: inSpace(async (space, req) => {
          const input = HoldInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          turns.hold(space.id, input.data.id, input.data.on);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/queue/continue": {
        POST: inSpace((space) => {
          turns.goOn(space.id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/hand-over": {
        POST: inSpace(async (space, req) => {
          const choice = ChoiceInput.safeParse(await req.json().catch(() => null));
          if (!choice.success) return Response.json({ error: "Pick a model." }, { status: 400 });
          turns.handOver(space.id, choice.data);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/stop": {
        POST: inSpace((space) => {
          turns.stop(space.id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/workers/:worker/:action": {
        GET: inSpace((space, _req, { worker, action }) => {
          if (action !== "report" || !store.worker(space.id, worker!)) return notFound();
          const { brief, report } = store.workerJob(worker!);
          return Response.json({ brief, report });
        }),
        POST: inSpace((space, _req, params) => {
          const worker = store.worker(space.id, params.worker!);
          if (!worker) return notFound();
          const { id } = worker;
          if (params.action === "stop") turns.workers.stop(space.id, id);
          else if (params.action === "retry") turns.workers.retry(space.id, id);
          else if (params.action === "tell") turns.tell(space.id);
          else if (params.action === "dismiss") store.dismissWorker(space.id, id);
          else return notFound();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/transcripts/try": {
        POST: local(() => {
          transcripts?.tryNow();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/zone": {
        POST: local(async (req) => {
          const input = ZoneInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          store.setZone(input.data.zone);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/jobs": {
        POST: inSpace(async (space, req) => {
          const input = JobChange.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          const { id, ...change } = input.data;
          if (!store.markJobs(space.id, [id], change)) return notFound();
          turns.publishJobs(space.id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/tables": {
        POST: inSpace(async (space, req) => {
          const input = NewTable.safeParse(await req.json().catch(() => null));
          if (!input.success) return badTable();
          return tryTable(space.id, () => {
            const { name, columns } = input.data;
            const edits = columns.map((column) => ({
              do: "add column" as const,
              id: crypto.randomUUID().slice(0, 8),
              column,
            }));
            return store.addTable(
              space.id,
              applyEdits({ name, columns: [], rows: [] }, edits).after,
            ).id;
          });
        }),
      },
      "/api/spaces/:id/tables/undo": {
        POST: inSpace(async (space, req) => {
          const input = UndoInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          return tryTable(space.id, () => {
            if (!store.undoTable(space.id, input.data.changes))
              throw new TableError("This can no longer be undone.");
            return null;
          });
        }),
      },
      "/api/spaces/:id/tables/:table/:action": {
        POST: inSpace(async (space, req, params) => {
          const id = params.table!;
          if (params.action === "restore")
            return tryTable(space.id, () => {
              store.restoreTable(space.id, id);
              return null;
            });
          if (!store.table(space.id, id)) return notFound();
          if (params.action === "edit") {
            const input = EditsInput.safeParse(await req.json().catch(() => null));
            if (!input.success) return badTable();
            return tryTable(space.id, () => store.editTable(space.id, id, input.data.edits));
          }
          if (params.action === "delete")
            return tryTable(space.id, () => {
              store.deleteTable(space.id, id);
              return null;
            });
          if (params.action === "seen")
            return tryTable(space.id, () => {
              store.seeTable(space.id, id);
              return null;
            });
          return notFound();
        }),
      },
      "/api/spaces/:id/schedules": {
        POST: inSpace(async (space, req) => {
          const form = ScheduleForm.safeParse(await req.json().catch(() => null));
          if (!form.success) return badSchedule();
          return trySchedule(() => turns.schedules.add(space.id, form.data));
        }),
      },
      "/api/spaces/:id/schedules/:schedule/:action": {
        POST: inSpace(async (space, req, params) => {
          const id = params.schedule!;
          const { schedules } = turns;
          if (!store.schedule(space.id, id)) return notFound();
          if (params.action === "run") {
            if (!schedules.run(space.id, id))
              return Response.json({ error: "It is running already." }, { status: 409 });
          } else if (params.action === "change") {
            const change = ScheduleChange.safeParse(await req.json().catch(() => null));
            if (!change.success) return badSchedule();
            return trySchedule(() => schedules.change(space.id, id, change.data));
          } else if (params.action === "delete") schedules.remove(space.id, id);
          else return notFound();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/facts": {
        POST: inSpace(async (space, req) => {
          const fact = FactInput.safeParse(await req.json().catch(() => null));
          if (!fact.success)
            return Response.json({ error: "That could not be saved." }, { status: 400 });
          store.saveFact(space.id, fact.data);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/facts/remove": {
        POST: inSpace(async (space, req) => {
          const fact = FactKey.safeParse(await req.json().catch(() => null));
          if (!fact.success) return notFound();
          store.removeFact(space.id, fact.data.topic, fact.data.everywhere);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/add/file": {
        POST: inSpace(async (space, req) => {
          server.timeout(req, 0);
          const file = (await req.formData().catch(() => null))?.get("file");
          if (!(file instanceof File))
            return Response.json({ error: "The file did not arrive. Try again." }, { status: 400 });
          try {
            return Response.json(await addFile(store, space.id, file));
          } catch (error) {
            if (!(error instanceof UploadError)) throw error;
            return Response.json({ error: error.message }, { status: 400 });
          }
        }),
      },
      "/api/spaces/:id/add/link": {
        POST: inSpace(async (space, req) => {
          const url = linkIn((await field(req, "url", 4000)) ?? "");
          if (!url)
            return Response.json(
              { error: "This is not a link. It looks like example.com/page." },
              { status: 400 },
            );
          server.timeout(req, 0);
          try {
            return Response.json(await addLink(store, reader, space.id, url));
          } catch (error) {
            const why = error instanceof Error ? error.message : "";
            return Response.json(
              { error: `This link could not be saved. ${why}`.trim() },
              { status: 502 },
            );
          }
        }),
      },
      "/api/spaces/:id/move": {
        POST: inSpace(async (space, req) => {
          const move = MoveInput.safeParse(await req.json().catch(() => null));
          if (!move.success) return notFound();
          // One that was deleted meanwhile, such as in another tab, does not stop the others.
          const ids = move.data.ids.filter((id) => store.source(space.id, id)?.here);
          if (!ids.length) return notFound();
          store.moveSources(space.id, ids, move.data.folder);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/labels": {
        POST: inSpace(async (space, req) => {
          const edit = LabelInput.safeParse(await req.json().catch(() => null));
          if (!edit.success) return notFound();
          const { ids, label, on } = edit.data;
          if (!store.editLabel(space.id, ids, label, on)) return notFound();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/shelf": {
        POST: inSpace(async (space, req) => {
          const shelf = ShelfInput.safeParse(await req.json().catch(() => null));
          if (!shelf.success) return notFound();
          const { ids, on } = shelf.data;
          if (on) {
            if (!ids.filter((id) => store.putBack(space.id, id)).length) return notFound();
          } else for (const id of ids) store.remove(space.id, id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/plans": {
        POST: inSpace(async (space, req) => {
          const input = NewPlanInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return badPlan();
          return tryPlan(space.id, () => {
            const stages = [{ id: crypto.randomUUID().slice(0, 8), name: "", tasks: [] }];
            return store.addPlan(space.id, { ...input.data, learning: false, stages }).id;
          });
        }),
      },
      "/api/spaces/:id/plans/tick": {
        POST: inSpace(async (space, req) => {
          const input = TickInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          const { id, done } = input.data;
          if (!store.tickTasks(space.id, [id], done).length) return notFound();
          turns.publishPlans(space.id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/plans/asked": {
        POST: inSpace(async (space, req) => {
          const input = AskedInput.safeParse(await req.json().catch(() => null));
          return input.success && store.stopAsking(space.id, input.data.id)
            ? new Response(null, { status: 204 })
            : notFound();
        }),
      },
      "/api/spaces/:id/plans/:plan/:action": {
        POST: inSpace(async (space, req, params) => {
          const id = params.plan!;
          const body: unknown = await req.json().catch(() => null);
          if (params.action === "edit") {
            const input = PlanEditsInput.safeParse(body);
            if (!input.success) return badPlan();
            return tryPlan(space.id, () => store.editPlan(space.id, id, input.data.edits, true).id);
          }
          const settle = SettleInput.safeParse(body);
          const done =
            params.action === "delete"
              ? store.deletePlan(space.id, id)
              : params.action === "restore"
                ? store.restorePlan(space.id, id)
                : params.action === "settle" &&
                  settle.success &&
                  store.settlePlan(space.id, id, settle.data.use);
          if (!done) return notFound();
          turns.publishPlans(space.id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/inbox/dismiss": {
        POST: inSpace(async (space, req) => {
          const input = DismissInput.safeParse(await req.json().catch(() => null));
          if (!input.success) return notFound();
          store.dismissFinds(space.id, input.data.ids, input.data.dismissed);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/inbox/:find/save": {
        POST: inSpace(async (space, req, params) => {
          const find = store.inbox(space.id).find((f) => f.id === params.find);
          if (!find) return notFound();
          server.timeout(req, 0);
          try {
            // No folder yet, as with a kept card.
            const { url, title, reason } = find;
            const tools = new LibraryTools(store, reader, space.id, () => {});
            await tools.save({ url, title, reason, labels: [], folder: null });
            return new Response(null, { status: 204 });
          } catch (error) {
            const why = error instanceof Error ? error.message : "";
            return Response.json(
              { error: `No copy could be saved. ${why}`.trim() },
              { status: 502 },
            );
          }
        }),
      },
      "/api/spaces/:id/cards/:card/keep": {
        POST: inSpace((space, _req, params) => {
          // No folder yet. The agent files loose sources the next time it answers.
          const about = { reason: "You saved this from an answer.", labels: [], folder: null };
          return store.keepCard(space.id, params.card!, about)
            ? new Response(null, { status: 204 })
            : notFound();
        }),
      },
      "/api/spaces/:id/exercises/:card/:at": {
        POST: inSpace(async (space, req, params) => {
          const reply = ReplyInput.safeParse(await req.json().catch(() => null));
          const card = store.exercises(space.id, params.card!);
          const at = Number(params.at);
          const item = card?.items[at];
          if (!card || !item) return notFound();
          const [turnId] = params.card!.split(":");
          const running = store.turns(space.id).find((t) => t.status === "running");
          if (running?.id === turnId)
            return Response.json({ error: "The agent is still writing this." }, { status: 409 });
          if (running?.about.some((s) => s.kind === "answers" && s.text === params.card))
            return Response.json({ error: "The agent is still judging this." }, { status: 409 });
          const found = reply.success ? judge(item, reply.data, checkWriting) : null;
          if (!reply.success || !found)
            return Response.json({ error: "This answer is not complete." }, { status: 400 });
          const outcome = { reply: reply.data, ...found, better: null, source: null, back: null };
          const turn = store.setOutcome(space.id, params.card!, at, outcome);
          turns.publish(turn);
          return Response.json(turn);
        }),
      },
      "/api/spaces/:id/practice/stop": {
        POST: inSpace(async (space, req) => {
          const input = SkillPractice.safeParse(await req.json().catch(() => null));
          return input.success && store.stopPractice(space.id, input.data.skill)
            ? new Response(null, { status: 204 })
            : notFound();
        }),
      },
      "/api/strokes/:character": {
        GET: local((req: Bun.BunRequest<"/api/strokes/:character">) => {
          const strokes = strokesOf(decodeURIComponent(req.params.character));
          return strokes
            ? Response.json(strokes, { headers: { "cache-control": "private, max-age=604800" } })
            : notFound();
        }),
      },
      "/api/spaces/:id/sources/:source/card": {
        GET: inSpace((space, _req, params) => {
          const source = store.source(space.id, params.source);
          const card = source && store.keptCard(source);
          return card ? Response.json(card) : notFound();
        }),
      },
      "/api/spaces/:id/search": {
        GET: inSpace((space, req) =>
          Response.json(store.search(space.id, new URL(req.url).searchParams.get("q") ?? "", 50)),
        ),
      },
      // The space here is the one that is looking, because each space has its own links.
      "/api/spaces/:id/sources/:source/links": {
        GET: inSpace((space, _req, params) => {
          const source = store.source(space.id, params.source);
          return source ? Response.json(store.links(space.id, source)) : notFound();
        }),
        POST: inSpace(async (space, req, params) => {
          const edit = LinkEdit.safeParse(await req.json().catch(() => null));
          const { other, removed } = edit.data ?? {};
          if (!other || removed === undefined) return notFound();
          return store.removeLink(space.id, params.source, other, removed)
            ? new Response(null, { status: 204 })
            : notFound();
        }),
      },
      // PUT also undoes DELETE.
      "/api/spaces/:id/sources/:source/versions/:version": {
        PUT: inSpace((space, _req, { source: id, version }) => {
          const both = [id, version].map((one) => store.source(space.id, one));
          if (both.some((s) => s?.kind !== "image" || s.spaceId !== space.id)) return notFound();
          store.setVersion(space.id, both[0]!.id, version);
          turns.publishEverywhere({ library: true });
          return new Response(null, { status: 204 });
        }),
        DELETE: inSpace((space, _req, { source: id, version }) => {
          if (!store.takeOutVersion(space.id, id, version)) return notFound();
          turns.publishEverywhere({ library: true });
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/sources/:source/claims": {
        GET: inSpace((space, _req, params) => {
          const source = store.source(space.id, params.source);
          return source ? Response.json(store.claims(source)) : notFound();
        }),
      },
      "/api/spaces/:id/sources/:source/text": {
        GET: inSpace((space, _req, params) => {
          const source = store.source(space.id, params.source);
          const text = source && store.text(source);
          return text === null ? notFound() : new Response(text);
        }),
      },
      "/api/spaces/:id/sources/:source/transcript": {
        POST: inSpace(async (space, req, params) => {
          const source = store.source(space.id, params.source);
          const wish = await field(req, "language", 10);
          const language = TRANSCRIPT_LANGUAGES.find((l) => l === wish);
          if (!source || !language) return notFound();
          server.timeout(req, 0);
          const problem = await fetchAgain(store, reader, source, language);
          if (problem) return Response.json({ error: problem }, { status: 502 });
          turns.publishEverywhere({ library: true });
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/sources/:source/original": {
        GET: inSpace(async (space, _req, params) => {
          const source = store.source(space.id, params.source);
          const file = source && (await store.original(source));
          if (!file) return notFound();
          // Browsers show a PDF in a viewer of their own. Anything else is only ever downloaded.
          const pdf = isPdf(file.bytes);
          return new Response(file.bytes as BodyInit, {
            headers: {
              "content-type": pdf ? "application/pdf" : "application/octet-stream",
              "x-content-type-options": "nosniff",
              "cache-control": "private, max-age=31536000, immutable",
              "content-disposition": `${pdf ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
            },
          });
        }),
      },
      "/api/spaces/:id/sources/:source/pictures/:number": {
        GET: inSpace(async (space, _req, params) => {
          const source = store.source(space.id, params.source);
          const image = source && (await store.picture(source, Number(params.number)));
          if (!image) return notFound();
          const shown = picture(image);
          // Another version can take this number later.
          if (source.versions.length) shown.headers.set("cache-control", "private, no-cache");
          return shown;
        }),
      },
      "/api/spaces/:id/sources/:source/image": {
        GET: inSpace(async (space, _req, params) => {
          const source = store.source(space.id, params.source);
          const image = source && (await store.image(source, params.source));
          return image ? picture(image) : notFound();
        }),
      },
      "/api/spaces/:id/attachments/:attachment": {
        GET: inSpace(async (space, req, params) => {
          const attachment = store.attachment(space.id, params.attachment);
          const bytes = attachment && (await store.files.read(attachment.key));
          if (!bytes) return notFound();
          const shown = attachment.isImage ? "image/webp" : attachment.mime;
          // Pictures were re-encoded here, and recordings only play. Anything else is only ever downloaded, never opened as a page.
          return inParts(req, bytes, {
            headers: {
              "content-type": shown ?? "application/octet-stream",
              "x-content-type-options": "nosniff",
              "cache-control": "private, max-age=31536000, immutable",
              ...(!shown && {
                "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
              }),
            },
          });
        }),
      },
      "/api/spaces/:id/events": {
        GET: inSpace((space, req) => {
          server.timeout(req, 0);
          let end = () => {};
          let beat: Timer;
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(": open\n\n");
              end = turns.listen(space.id, (event) =>
                controller.enqueue(`data: ${JSON.stringify(event)}\n\n`),
              );
              beat = setInterval(() => {
                if (lock.allows(req)) return controller.enqueue(": still here\n\n");
                // Signed out in another tab, or the days are over.
                clearInterval(beat);
                end();
                controller.close();
              }, BEAT);
            },
            cancel: () => {
              clearInterval(beat);
              end();
            },
          });
          return new Response(stream, {
            headers: {
              "content-type": "text/event-stream",
              "cache-control": "no-store",
              // Without this, nginx holds the answer back until it is finished.
              "x-accel-buffering": "no",
            },
          });
        }),
      },
    },
    fetch: notFound,
    error(error) {
      console.error(error);
      return Response.json({ error: "Something went wrong." }, { status: 500 });
    },
  });
  return server;
}
