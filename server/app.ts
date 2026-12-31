import { dirname, join } from "node:path";
import type { HTMLBundle } from "bun";
import { SPACE_PURPOSES } from "../shared/space-purpose.ts";
import { z } from "zod";
import { EFFORTS, MAX_FACT, type Session, type Space } from "../shared/types.ts";
import type { Agent } from "./agent.ts";
import { LibraryTools } from "./library-tools.ts";
import { type Access, Lock } from "./lock.ts";
import type { Reader } from "./reader.ts";
import { SkillError, type Skills } from "./skills.ts";
import type { Image, Store } from "./store.ts";
import { MAX_BYTES, MAX_FILES, readUpload, type Upload, UploadError } from "./uploads.ts";
import { Turns } from "./turns.ts";

type Config = {
  store: Store;
  agent: Agent;
  reader: Reader;
  skills: Skills;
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

const MoveInput = z.object({ folder: z.string().trim().min(1).max(30).nullable() });
const DismissInput = z.object({ ids: z.array(z.string()).min(1), dismissed: z.boolean() });
const SpaceInput = z.object({
  name: z.string().trim().min(1).max(60),
  purpose: z.enum(SPACE_PURPOSES),
});
const SettleInput = z.object({ use: z.enum(["new", "old"]) });
const TickInput = z.object({ id: z.string(), done: z.boolean() });
const ShelfInput = z.object({ on: z.boolean() });
const AskInput = z.object({
  question: z.string().trim().max(20_000),
  model: z
    .string()
    .regex(/^[\w.[\]-]{1,80}$/)
    .nullable()
    .default(null),
  effort: z.enum(EFFORTS).nullable().default(null),
  skill: z.string().nullable().default(null),
});
const SkillName = z.object({ name: z.string() });
const SkillInput = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1).max(1024),
  instructions: z.string().trim().min(1).max(50_000),
  isNew: z.boolean(),
});

const notFound = () => Response.json({ error: "Not found" }, { status: 404 });

async function field(req: Request, name: string, max: number): Promise<string | null> {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const value = body?.[name];
  return typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null;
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
  skills,
  page,
  port,
  access = { address: null, password: null },
  development = false,
}: Config) {
  const lock = new Lock(store, access.password);
  const turns = new Turns(store, agent, reader, skills);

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
      "/api/spaces/deleted": { GET: local(() => Response.json(store.deletedSpaces())) },
      "/api/spaces/:id/delete": {
        POST: inSpace((space) => {
          turns.stop(space.id);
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
      "/api/spaces/:id/restore": {
        POST: inSpace((space) => {
          store.restoreSpace(space);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id": { GET: inSpace((space) => Response.json(store.view(space))) },
      "/api/spaces/:id/ask": {
        POST: inSpace(async (space, req) => {
          if (!store.spaces().some((s) => s.id === space.id))
            return Response.json({ error: "This space was deleted." }, { status: 410 });
          const form = await req.formData().catch(() => null);
          const asked = AskInput.safeParse(form && Object.fromEntries(form));
          const files = form?.getAll("files").filter((f) => f instanceof File) ?? [];
          if (!asked.success || (!asked.data.question && !files.length && !asked.data.skill))
            return Response.json({ error: "Write a question first." }, { status: 400 });
          if (asked.data.skill && !skills.enabled().includes(asked.data.skill))
            return Response.json({ error: "That skill is turned off." }, { status: 400 });
          const attachments: Upload[] = [];
          try {
            if (files.length > MAX_FILES || files.reduce((sum, f) => sum + f.size, 0) > MAX_BYTES)
              throw new UploadError(
                `Send up to ${MAX_FILES} files and ${MAX_BYTES / 1e6} MB at a time.`,
              );
            for (const file of files) attachments.push(await readUpload(file));
          } catch (error) {
            if (!(error instanceof UploadError)) throw error;
            return Response.json({ error: error.message }, { status: 400 });
          }
          const { question, skill, ...choice } = asked.data;
          const turn = turns.start(space, { question, attachments, choice, skill });
          return turn
            ? Response.json(turn)
            : Response.json({ error: "This space is still answering." }, { status: 409 });
        }),
      },
      "/api/spaces/:id/stop": {
        POST: inSpace((space) => {
          turns.stop(space.id);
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
      "/api/spaces/:id/sources/:source/move": {
        POST: inSpace(async (space, req, params) => {
          const move = MoveInput.safeParse(await req.json().catch(() => null));
          if (!move.success || !store.source(space.id, params.source)?.here) return notFound();
          store.moveSources(space.id, [params.source], move.data.folder);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/sources/:source/shelf": {
        POST: inSpace(async (space, req, params) => {
          const shelf = ShelfInput.safeParse(await req.json().catch(() => null));
          if (!shelf.success) return notFound();
          const id = params.source!;
          if (shelf.data.on) {
            if (!store.putBack(space.id, id)) return notFound();
          } else store.remove(space.id, id);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/spaces/:id/roadmap/tick": {
        POST: inSpace(async (space, req) => {
          const tick = TickInput.safeParse(await req.json().catch(() => null));
          return tick.success && store.tickTasks(space.id, [tick.data.id], tick.data.done).length
            ? new Response(null, { status: 204 })
            : notFound();
        }),
      },
      "/api/spaces/:id/roadmap/settle": {
        POST: inSpace(async (space, req) => {
          const input = SettleInput.safeParse(await req.json().catch(() => null));
          return input.success && store.settleRoadmap(space.id, input.data.use)
            ? new Response(null, { status: 204 })
            : notFound();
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
      "/api/spaces/:id/sources/:source/text": {
        GET: inSpace((space, _req, params) => {
          const source = store.source(space.id, params.source);
          const text = source && store.text(source);
          return text === null ? notFound() : new Response(text);
        }),
      },
      "/api/spaces/:id/sources/:source/pictures/:number": {
        GET: inSpace(async (space, _req, params) => {
          const source = store.source(space.id, params.source);
          const image = source && (await store.picture(source, Number(params.number)));
          return image ? picture(image) : notFound();
        }),
      },
      "/api/spaces/:id/sources/:source/image": {
        GET: inSpace(async (space, _req, params) => {
          const source = store.source(space.id, params.source);
          const image = source && (await store.image(source));
          return image ? picture(image) : notFound();
        }),
      },
      "/api/spaces/:id/attachments/:attachment": {
        GET: inSpace(async (space, _req, params) => {
          const attachment = store.attachment(space.id, params.attachment);
          const bytes = attachment && (await store.files.read(attachment.key));
          if (!bytes) return notFound();
          // Pictures were re-encoded here. Anything else is only ever downloaded, never opened as a page.
          return new Response(bytes as BodyInit, {
            headers: {
              "content-type": attachment.isImage ? "image/webp" : "application/octet-stream",
              "x-content-type-options": "nosniff",
              "cache-control": "private, max-age=31536000, immutable",
              ...(!attachment.isImage && {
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
              end = turns.listen(space.id, (turn) =>
                controller.enqueue(`data: ${JSON.stringify(turn)}\n\n`),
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
