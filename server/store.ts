import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  Attachment,
  Fact,
  AnswerUsage,
  ModelTotal,
  SearchHit,
  Source,
  Space,
  SpaceView,
  Step,
  Turn,
  TurnStatus,
} from "../shared/types.ts";
import type { Card } from "../shared/cards.ts";
import type { Upload } from "./uploads.ts";
import { excerpt, normalize, rank } from "./search.ts";

export type Image = { bytes: Uint8Array; type: string };
export type NewSource = Pick<Source, "url" | "title" | "kind" | "reason" | "labels" | "folder"> & {
  attachmentId?: string;
  text: string | null;
  image: Image | null;
};

type SourceRow = Omit<Source, "labels" | "hasCopy" | "hasImage"> & {
  labels: string;
  hasCopy: number;
  imageType: string | null;
};
type AttachmentRow = Omit<Attachment, "image"> & { width: number | null; height: number | null };
type TurnRow = Omit<Turn, "steps" | "cards" | "sources" | "usage" | "attachments"> & {
  steps: string;
  cards: string;
  sourceIds: string;
  usage: string | null;
};

const SOURCE =
  "id, spaceId, url, title, kind, reason, labels, folder, hasCopy, imageType, attachmentId, savedAt";
const TURN =
  "id, spaceId, question, status, steps, answer, cards, sourceIds, error, usage, startedAt, finishedAt";

const toSource = ({ labels, hasCopy, imageType, ...row }: SourceRow): Source => ({
  ...row,
  labels: JSON.parse(labels),
  hasCopy: !!hasCopy,
  hasImage: imageType !== null,
});

/** The same page shared with a different tracking tag is still the same source. */
export function canonicalUrl(raw: string): string {
  const url = new URL(raw);
  url.hash = "";
  for (const key of Array.from(url.searchParams.keys()))
    if (/^(utm_.*|fbclid|gclid|si)$/.test(key)) url.searchParams.delete(key);
  const video = youtubeId(url);
  return video ? `https://www.youtube.com/watch?v=${video}` : url.href;
}

export function youtubeId(url: URL): string | null {
  const host = url.hostname.replace(/^(www|m)\./, "");
  const id =
    host === "youtu.be"
      ? url.pathname.slice(1)
      : host === "youtube.com"
        ? (url.searchParams.get("v") ??
          url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1])
        : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Spaces, sources and conversations. Facts live in SQLite; the readable copies are plain files the user can open. */
export class Store {
  #db: Database;
  #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
    mkdirSync(dir, { recursive: true });
    this.#db = new Database(join(dir, "library.db"));
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, sessionId TEXT);
      CREATE TABLE IF NOT EXISTS sources (
        id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), url TEXT NOT NULL, title TEXT NOT NULL,
        kind TEXT NOT NULL, reason TEXT NOT NULL, labels TEXT NOT NULL, hasCopy INTEGER NOT NULL, imageType TEXT,
        savedAt TEXT NOT NULL, body TEXT NOT NULL, UNIQUE (spaceId, url));
      CREATE TABLE IF NOT EXISTS turns (
        id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), question TEXT NOT NULL, status TEXT NOT NULL,
        steps TEXT NOT NULL DEFAULT '[]', answer TEXT NOT NULL DEFAULT '', sourceIds TEXT NOT NULL DEFAULT '[]', error TEXT);
      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY, turnId TEXT NOT NULL REFERENCES turns(id), spaceId TEXT NOT NULL, name TEXT NOT NULL,
        size INTEGER NOT NULL, width INTEGER, height INTEGER);
      -- An empty spaceId means every space knows it.
      CREATE TABLE IF NOT EXISTS facts (
        spaceId TEXT NOT NULL, topic TEXT NOT NULL COLLATE NOCASE, text TEXT NOT NULL, updatedAt TEXT NOT NULL,
        PRIMARY KEY (spaceId, topic));
    `);
    const { user_version: version } = this.#db.query("PRAGMA user_version").get() as {
      user_version: number;
    };
    if (version < 1) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE turns ADD COLUMN usage TEXT;
        ALTER TABLE turns ADD COLUMN startedAt TEXT;
        ALTER TABLE turns ADD COLUMN finishedAt TEXT;
        PRAGMA user_version = 1;
        COMMIT;
      `);
    }
    // Notes have no link. SQLite can only drop NOT NULL by building the table again.
    if (version < 2) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE newSources (
          id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), url TEXT, title TEXT NOT NULL,
          kind TEXT NOT NULL, reason TEXT NOT NULL, labels TEXT NOT NULL, hasCopy INTEGER NOT NULL, imageType TEXT,
          savedAt TEXT NOT NULL, body TEXT NOT NULL, UNIQUE (spaceId, url));
        INSERT INTO newSources SELECT id, spaceId, url, title, kind, reason, labels, hasCopy, imageType, savedAt, body
          FROM sources ORDER BY rowid;
        DROP TABLE sources;
        ALTER TABLE newSources RENAME TO sources;
        PRAGMA user_version = 2;
        COMMIT;
      `);
    }
    if (version < 3) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN folder TEXT;
        PRAGMA user_version = 3;
        COMMIT;
      `);
    }
    if (version < 4) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN attachmentId TEXT;
        PRAGMA user_version = 4;
        COMMIT;
      `);
    }
    if (version < 5) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE turns ADD COLUMN cards TEXT NOT NULL DEFAULT '[]';
        PRAGMA user_version = 5;
        COMMIT;
      `);
    }
    // Nothing can still be running when the program has just started.
    this.#db.exec("UPDATE turns SET status = 'stopped' WHERE status = 'running'");
  }

  close() {
    this.#db.close();
  }

  spaces(): Space[] {
    return this.#db.query("SELECT id, name FROM spaces ORDER BY rowid").all() as Space[];
  }

  space(id: string): Space | null {
    return (
      (this.#db.query("SELECT id, name FROM spaces WHERE id = ?").get(id) as Space | undefined) ??
      null
    );
  }

  /** Returns the existing space when the name is taken. */
  createSpace(name: string): Space {
    this.#db.query("INSERT OR IGNORE INTO spaces (id, name) VALUES (?, ?)").run(randomUUID(), name);
    return this.#db.query("SELECT id, name FROM spaces WHERE name = ?").get(name) as Space;
  }

  view(space: Space): SpaceView {
    return {
      space,
      sources: this.sources(space.id),
      turns: this.turns(space.id),
      facts: this.facts(space.id),
    };
  }

  /** Everything this space knows about the user, in the order it was learned. */
  facts(spaceId: string): Fact[] {
    const rows = this.#db
      .query(
        "SELECT topic, text, spaceId = '' AS everywhere, updatedAt FROM facts WHERE spaceId IN ('', ?) ORDER BY rowid",
      )
      .all(spaceId) as (Omit<Fact, "everywhere"> & { everywhere: number })[];
    return rows.map((row) => ({ ...row, everywhere: !!row.everywhere }));
  }

  saveFact(spaceId: string, fact: Omit<Fact, "updatedAt">) {
    this.#db
      .query(
        `INSERT INTO facts (spaceId, topic, text, updatedAt) VALUES (?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET text = excluded.text, updatedAt = excluded.updatedAt`,
      )
      .run(fact.everywhere ? "" : spaceId, fact.topic, fact.text, new Date().toISOString());
  }

  /** Returns false when there was nothing to remove. */
  removeFact(spaceId: string, topic: string, everywhere: boolean): boolean {
    return (
      this.#db
        .query("DELETE FROM facts WHERE spaceId = ? AND topic = ?")
        .run(everywhere ? "" : spaceId, topic).changes > 0
    );
  }

  sessionId(spaceId: string): string | null {
    return (
      this.#db.query("SELECT sessionId FROM spaces WHERE id = ?").get(spaceId) as {
        sessionId: string | null;
      }
    ).sessionId;
  }

  setSessionId(spaceId: string, sessionId: string | null) {
    this.#db.query("UPDATE spaces SET sessionId = ? WHERE id = ?").run(sessionId, spaceId);
  }

  sources(spaceId: string): Source[] {
    const rows = this.#db
      .query(`SELECT ${SOURCE} FROM sources WHERE spaceId = ? ORDER BY rowid DESC`)
      .all(spaceId);
    return (rows as SourceRow[]).map(toSource);
  }

  source(spaceId: string, id: string): Source | null {
    const row = this.#db
      .query(`SELECT ${SOURCE} FROM sources WHERE spaceId = ? AND id = ?`)
      .get(spaceId, id);
    return row ? toSource(row as SourceRow) : null;
  }

  sourceByUrl(spaceId: string, url: string): Source | null {
    const row = this.#db
      .query(`SELECT ${SOURCE} FROM sources WHERE spaceId = ? AND url = ?`)
      .get(spaceId, canonicalUrl(url));
    return row ? toSource(row as SourceRow) : null;
  }

  /** The same file sent again counts as the same source. */
  sourceByAttachment(spaceId: string, attachmentId: string): Source | null {
    const row = this.#db
      .query(
        `SELECT ${SOURCE} FROM sources WHERE spaceId = ?1 AND attachmentId IN (
           SELECT a.id FROM attachments a JOIN attachments b ON a.name = b.name AND a.size = b.size
           WHERE a.spaceId = ?1 AND b.id = ?2)`,
      )
      .get(spaceId, attachmentId);
    return row ? toSource(row as SourceRow) : null;
  }

  /** Saving a page twice keeps the first copy. */
  saveSource(spaceId: string, input: NewSource): Source {
    const existing = input.url === null ? null : this.sourceByUrl(spaceId, input.url);
    if (existing) return existing;
    const id = randomUUID();
    const url = input.url === null ? null : canonicalUrl(input.url);
    mkdirSync(join(this.#dir, "sources", spaceId), { recursive: true });
    if (input.text !== null)
      writeFileSync(
        this.#path(spaceId, id, "md"),
        [`# ${input.title}`, url, input.text].filter(Boolean).join("\n\n") + "\n",
      );
    if (input.image) writeFileSync(this.#path(spaceId, id, "image"), input.image.bytes);
    this.#db
      .query(`INSERT INTO sources (${SOURCE}, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        id,
        spaceId,
        url,
        input.title,
        input.kind,
        input.reason,
        JSON.stringify(input.labels),
        this.#folderName(spaceId, input.folder),
        Number(input.text !== null),
        input.image?.type ?? null,
        input.attachmentId ?? null,
        new Date().toISOString(),
        input.text ?? "",
      );
    return this.source(spaceId, id)!;
  }

  /** Null takes them out of their folder. */
  moveSources(spaceId: string, ids: string[], folder: string | null) {
    const name = this.#folderName(spaceId, folder);
    const move = this.#db.query("UPDATE sources SET folder = ? WHERE id = ? AND spaceId = ?");
    for (const id of ids) move.run(name, id, spaceId);
  }

  /** "hands" goes into an existing "Hands", so letter case never makes a second folder. */
  #folderName(spaceId: string, wanted: string | null): string | null {
    const name = wanted?.trim();
    if (!name) return null;
    const known = this.#db
      .query("SELECT folder FROM sources WHERE spaceId = ? AND folder = ? COLLATE NOCASE LIMIT 1")
      .get(spaceId, name) as { folder: string } | null;
    return known?.folder ?? name;
  }

  updateNote(
    note: Source,
    input: Pick<NewSource, "title" | "reason" | "labels" | "folder"> & { text: string },
  ) {
    writeFileSync(this.#path(note.spaceId, note.id, "md"), `# ${input.title}\n\n${input.text}\n`);
    this.#db
      .query(
        "UPDATE sources SET title = ?, reason = ?, labels = ?, folder = ?, body = ? WHERE id = ?",
      )
      .run(
        input.title,
        input.reason,
        JSON.stringify(input.labels),
        this.#folderName(note.spaceId, input.folder),
        input.text,
        note.id,
      );
    return this.source(note.spaceId, note.id)!;
  }

  text(source: Source): string | null {
    if (!source.hasCopy) return null;
    return (
      this.#db.query("SELECT body FROM sources WHERE id = ?").get(source.id) as { body: string }
    ).body;
  }

  image(source: Source): Image | null {
    const { imageType } = this.#db
      .query("SELECT imageType FROM sources WHERE id = ?")
      .get(source.id) as { imageType: string | null };
    return imageType
      ? { bytes: readFileSync(this.#path(source.spaceId, source.id, "image")), type: imageType }
      : null;
  }

  search(spaceId: string, query: string, limit = 10): SearchHit[] {
    const rows = this.#db
      .query(`SELECT ${SOURCE}, body FROM sources WHERE spaceId = ?`)
      .all(spaceId) as (SourceRow & { body: string })[];
    const docs = rows.map(({ body: text, ...row }) => {
      const source = toSource(row as SourceRow);
      return {
        source,
        text,
        heading: normalize([source.title, source.reason, ...source.labels].join(" ")),
        body: normalize(text),
      };
    });
    return rank(docs, query)
      .slice(0, limit)
      .map(({ source, text }) => ({ source, excerpt: excerpt(text, query) }));
  }

  turns(spaceId: string): Turn[] {
    const rows = this.#db
      .query(`SELECT ${TURN} FROM turns WHERE spaceId = ? ORDER BY rowid`)
      .all(spaceId) as TurnRow[];
    return rows.map(({ steps, cards, sourceIds, usage, ...row }) => ({
      ...row,
      attachments: this.#attachments(row.id),
      steps: JSON.parse(steps) as Step[],
      cards: JSON.parse(cards) as Card[],
      usage: usage === null ? null : (JSON.parse(usage) as AnswerUsage),
      sources: (JSON.parse(sourceIds) as string[]).flatMap((id) => this.source(spaceId, id) ?? []),
    }));
  }

  #attachments(turnId: string): Attachment[] {
    const rows = this.#db
      .query(
        "SELECT id, name, size, width, height FROM attachments WHERE turnId = ? ORDER BY rowid",
      )
      .all(turnId) as AttachmentRow[];
    return rows.map(({ width, height, ...row }) => ({
      ...row,
      image: width && height ? { width, height } : null,
    }));
  }

  attachment(spaceId: string, id: string): { name: string; isImage: boolean; path: string } | null {
    const row = this.#db
      .query("SELECT name, width FROM attachments WHERE id = ? AND spaceId = ?")
      .get(id, spaceId) as { name: string; width: number | null } | null;
    return (
      row && {
        name: row.name,
        isImage: row.width !== null,
        path: join(this.#dir, "attachments", spaceId, id),
      }
    );
  }

  #saveAttachment(turnId: string, spaceId: string, upload: Upload) {
    const id = randomUUID();
    const folder = join(this.#dir, "attachments", spaceId);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, id), upload.bytes);
    const [width, height] = upload.kind === "image" ? [upload.width, upload.height] : [null, null];
    this.#db
      .query(
        "INSERT INTO attachments (id, turnId, spaceId, name, size, width, height) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, turnId, spaceId, upload.name, upload.bytes.length, width, height);
  }

  startTurn(spaceId: string, question: string, uploads: Upload[] = []): Turn {
    const turn: Turn = {
      id: randomUUID(),
      spaceId,
      question,
      attachments: [],
      status: "running",
      steps: [],
      answer: "",
      cards: [],
      sources: [],
      error: null,
      usage: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    this.#db
      .query(
        "INSERT INTO turns (id, spaceId, question, status, startedAt) VALUES (?, ?, ?, 'running', ?)",
      )
      .run(turn.id, spaceId, question, turn.startedAt);
    for (const upload of uploads) this.#saveAttachment(turn.id, spaceId, upload);
    return { ...turn, attachments: this.#attachments(turn.id) };
  }

  finishTurn(turn: Turn & { status: Exclude<TurnStatus, "running"> }) {
    this.#db
      .query(
        "UPDATE turns SET status = ?, steps = ?, answer = ?, cards = ?, sourceIds = ?, error = ?, usage = ?, finishedAt = ? WHERE id = ?",
      )
      .run(
        turn.status,
        JSON.stringify(turn.steps),
        turn.answer,
        JSON.stringify(turn.cards),
        JSON.stringify(turn.sources.map((s) => s.id)),
        turn.error,
        turn.usage && JSON.stringify(turn.usage),
        turn.finishedAt,
        turn.id,
      );
  }

  /** The busiest model first. Answers that ended before Claude reported their tokens are left out. */
  modelTotals(since: Date): ModelTotal[] {
    const rows = this.#db
      .query("SELECT usage FROM turns WHERE usage IS NOT NULL AND startedAt >= ?")
      .all(since.toISOString()) as { usage: string }[];
    const totals = new Map<string, ModelTotal>();
    for (const row of rows) {
      const { model, effort, tokens } = JSON.parse(row.usage) as AnswerUsage;
      if (!tokens) continue;
      const key = `${model} ${effort}`;
      const total = totals.get(key) ?? {
        model,
        effort,
        answers: 0,
        tokens: { read: 0, cached: 0, written: 0 },
      };
      total.answers++;
      total.tokens.read += tokens.read;
      total.tokens.cached += tokens.cached;
      total.tokens.written += tokens.written;
      totals.set(key, total);
    }
    return [...totals.values()].toSorted((a, b) => b.answers - a.answers);
  }

  #path(spaceId: string, id: string, extension: string) {
    return join(this.#dir, "sources", spaceId, `${id}.${extension}`);
  }
}
