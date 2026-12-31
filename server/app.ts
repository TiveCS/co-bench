import { dirname, join } from "node:path";
import type { HTMLBundle } from "bun";
import { z } from "zod";
import { EFFORTS, MAX_FACT, type Space } from "../shared/types.ts";
import type { Agent } from "./agent.ts";
import type { Reader } from "./reader.ts";
import type { Store } from "./store.ts";
import { MAX_BYTES, MAX_FILES, readUpload, type Upload, UploadError } from "./uploads.ts";
import { Turns } from "./turns.ts";

type Config = {
  store: Store;
  agent: Agent;
  reader: Reader;
  page: HTMLBundle;
  port: number;
  development?: boolean;
};

const JAPANESE_FONT = dirname(
  Bun.resolveSync("@fontsource-variable/noto-sans-jp/index.css", import.meta.dir),
);

const WEEK = 7 * 24 * 60 * 60 * 1000;

const FactKey = z.object({ topic: z.string().min(1), everywhere: z.boolean() });
const FactInput = FactKey.extend({ text: z.string().trim().min(1).max(MAX_FACT) });

const MoveInput = z.object({ folder: z.string().trim().min(1).max(30).nullable() });
const AskInput = z.object({
  question: z.string().trim().max(20_000),
  model: z
    .string()
    .regex(/^[\w.[\]-]{1,80}$/)
    .nullable()
    .default(null),
  effort: z.enum(EFFORTS).nullable().default(null),
});

const notFound = () => Response.json({ error: "Not found" }, { status: 404 });

async function field(req: Request, name: string, max: number): Promise<string | null> {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const value = body?.[name];
  return typeof value === "string" && value.trim() && value.length <= max ? value.trim() : null;
}

export function serve({ store, agent, reader, page, port, development = false }: Config) {
  const turns = new Turns(store, agent, reader);

  /** Other websites open in the same browser must not reach this program, by any name for this computer. */
  const local =
    <R extends Request>(handler: (req: R) => Response | Promise<Response>) =>
    (req: R) => {
      const { host } = new URL(req.url);
      const origin = req.headers.get("origin");
      const known = [`localhost:${server.port}`, `127.0.0.1:${server.port}`];
      if (!known.includes(host) || (origin && !known.includes(origin.replace("http://", ""))))
        return new Response("Forbidden", { status: 403 });
      return handler(req);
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
        GET: local(async (req) => {
          const name = new URL(req.url).pathname.replace("/fonts/noto-sans-jp/", "");
          const known = name === "index.css" || /^files\/[\w-]+\.woff2$/.test(name);
          const file = Bun.file(join(JAPANESE_FONT, name));
          return known && (await file.exists())
            ? new Response(file, { headers: { "cache-control": "max-age=604800" } })
            : notFound();
        }),
      },
      "/api/login": { GET: local(async () => Response.json(await agent.login())) },
      "/api/usage": {
        GET: local(() => Response.json(store.modelTotals(new Date(Date.now() - WEEK)))),
      },
      "/api/spaces": {
        GET: local(() => Response.json(store.spaces())),
        POST: local(async (req) => {
          const name = await field(req, "name", 60);
          return name
            ? Response.json(store.createSpace(name))
            : Response.json(
                { error: "Give the space a name of up to 60 characters." },
                { status: 400 },
              );
        }),
      },
      "/api/spaces/:id": { GET: inSpace((space) => Response.json(store.view(space))) },
      "/api/spaces/:id/ask": {
        POST: inSpace(async (space, req) => {
          const form = await req.formData().catch(() => null);
          const asked = AskInput.safeParse(form && Object.fromEntries(form));
          const files = form?.getAll("files").filter((f) => f instanceof File) ?? [];
          if (!asked.success || (!asked.data.question && !files.length))
            return Response.json({ error: "Write a question first." }, { status: 400 });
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
          const { question, ...choice } = asked.data;
          const turn = turns.start(space, { question, attachments, choice });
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
          if (!move.success || !store.source(space.id, params.source)) return notFound();
          store.moveSources(space.id, [params.source], move.data.folder);
          return new Response(null, { status: 204 });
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
      "/api/spaces/:id/sources/:source/image": {
        GET: inSpace((space, _req, params) => {
          const source = store.source(space.id, params.source);
          const image = source && store.image(source);
          // The picture came from the web. The sandbox keeps a crafted SVG from running as a page.
          return image
            ? new Response(image.bytes as BodyInit, {
                headers: {
                  "content-type": image.type,
                  "content-security-policy":
                    "sandbox; default-src 'none'; style-src 'unsafe-inline'",
                  "x-content-type-options": "nosniff",
                  "cache-control": "max-age=31536000, immutable",
                },
              })
            : notFound();
        }),
      },
      "/api/spaces/:id/attachments/:attachment": {
        GET: inSpace((space, _req, params) => {
          const attachment = store.attachment(space.id, params.attachment);
          if (!attachment) return notFound();
          // Pictures were re-encoded here. Anything else is only ever downloaded, never opened as a page.
          return new Response(Bun.file(attachment.path), {
            headers: {
              "content-type": attachment.isImage ? "image/webp" : "application/octet-stream",
              "x-content-type-options": "nosniff",
              "cache-control": "max-age=31536000, immutable",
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
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(": open\n\n");
              end = turns.listen(space.id, (turn) =>
                controller.enqueue(`data: ${JSON.stringify(turn)}\n\n`),
              );
            },
            cancel: () => end(),
          });
          return new Response(stream, {
            headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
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
