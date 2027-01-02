import type { Told } from "./agent.ts";
import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { KEEP_DELETED_DAYS, KEEP_FINDS_DAYS } from "../shared/types.ts";
import type {
  Attachment,
  Fact,
  Find,
  AnswerUsage,
  Choice,
  Subject,
  ModelTotal,
  Pause,
  Queue,
  SearchHit,
  Source,
  Version,
  Space,
  SpaceSummary,
  SpaceView,
  Step,
  Turn,
  TurnStatus,
  Waiting,
  Worker,
  WorkerSettings,
} from "../shared/types.ts";
import {
  currentStage,
  editPlan,
  MAX_PLANS,
  type Plan,
  type PlanContent,
  type PlanEdit,
  PlanError,
  type Stage,
  STUCK_DAYS,
  type Stuck,
  type Task,
  tasksOf,
  ticked,
} from "../shared/plans.ts";
import type { Teaching } from "../shared/teaching.ts";
import { type ReadySubject, readyTeaching } from "./ready-teaching.ts";
import { type JobInput, jobKey, type JobStatus, type Vacancy } from "../shared/jobs.ts";
import type { Schedule, When } from "../shared/schedule.ts";
import type { SpacePurpose } from "../shared/space-purpose.ts";
import { LINK_SIDES, type LinkKind, SIDES, type SourceLink } from "../shared/links.ts";
import { asText, type Card, type CardOf, type KeptCard, type SelfReview } from "../shared/cards.ts";
import {
  isDue,
  isUnderstood,
  type Item,
  type Outcome,
  type Practice,
  practiced,
  type Reply,
  saidText,
  type Verdict,
} from "../shared/exercises.ts";
import type { Bucket } from "./bucket.ts";
import { Files } from "./files.ts";
import { drawPage } from "./pdf.ts";
import type { Read } from "./conversation.ts";
import { readUpload, type Upload } from "./uploads.ts";
import type { NewPicture } from "./reader.ts";
import type { Said } from "./youtube.ts";
import {
  applyEdits,
  type Edit,
  MAX_TABLES,
  type Table,
  type TableCard,
  TableError,
} from "../shared/tables.ts";
import type { Claim } from "../shared/claims.ts";
import type { Job } from "./workers.ts";
import { excerpt, normalize, rank } from "./search.ts";
import { tidyFolder, topFolder } from "../shared/folders.ts";

export type Image = { bytes: Uint8Array; type: string };
/** A file as the user or the web gave it, with its name. */
export type Original = { name: string; bytes: Uint8Array };
export type NewSource = Pick<Source, "url" | "title" | "kind" | "reason" | "labels" | "folder"> & {
  attachmentId?: string;
  cardId?: string;
  card?: KeptCard;
  text: string | null;
  image: Image | null;
  pictures?: NewPicture[];
  original?: Original;
  pages?: number;
  /** What tells one of the user's own files from another. */
  fileHash?: string;
  /** Set when its words can still come through the user's PC. */
  later?: Said["later"];
};

export type NewPrompt = Pick<Waiting, "question" | "about" | "skill" | "choice"> & {
  attachments: Upload[];
};

type About = Pick<Source, "reason" | "labels" | "folder">;

type SourceRow = Omit<
  Source,
  "labels" | "here" | "hasCopy" | "waiting" | "hasImage" | "pictures" | "versions"
> & {
  waiting: number | null;
  here: number;
  drawn: number;
  labels: string;
  pictures: string;
  versions: string;
  hasCopy: number;
  imageType: string | null;
};
type Link = {
  fromId: string;
  toId: string;
  kind: LinkKind;
  /** What the second source adds, for who reads the first one. And the other way around. */
  onFrom: string;
  onTo: string;
};
type AttachmentRow = Omit<Attachment, "image"> & { width: number | null; height: number | null };
type WorkerRow = Omit<Worker, "steps" | "usage" | "dismissed" | "model"> & {
  choice: string;
  steps: string;
  usage: string | null;
  dismissed: number;
};
const WORKER =
  "id, spaceId, title, status, schedule, team, choice, steps, error, usage, tell, dismissed, startedAt, finishedAt";
const toWorker = ({ choice, steps, usage, dismissed, ...row }: WorkerRow): Worker => ({
  ...row,
  model: (JSON.parse(choice) as Choice).model,
  steps: JSON.parse(steps),
  usage: usage === null ? null : JSON.parse(usage),
  dismissed: !!dismissed,
});
type OldRoadmap = { goal: string; stages: Omit<Stage, "id">[] };
const fromRoadmap = ({ goal, stages }: OldRoadmap): PlanContent => ({
  goal,
  learning: true,
  stages: stages.map((stage) => ({ ...stage, id: randomUUID().slice(0, 8) })),
});

type TableRow = { id: string; name: string; data: string; changedAt: string };
/** How many changes of a table can be taken back. */
const KEEP_CHANGES = 50;

/** Older ones are only kept for the answers that tell about them. */
const RECENT_WORKERS = 20;

type TurnRow = Omit<
  Turn,
  | "steps"
  | "cards"
  | "sources"
  | "usage"
  | "planLimit"
  | "attachments"
  | "workers"
  | "about"
  | "repeat"
> & {
  planLimit: string | null;
  repeat: string | null;
  workers: string;
  about: string;
  steps: string;
  cards: string;
  sourceIds: string;
  usage: string | null;
};

// `shelves` holds what is in each space's library. $space is the space that is looking.
const SOURCE = `s.id, s.spaceId, s.url, s.title, s.kind, s.reason, s.labels, shelves.folder, s.hasCopy, s.waiting, s.imageType, s.pictures,
  s.original, s.pages, s.attachmentId, attachments.mime, s.cardId, s.savedAt, shelves.sourceId IS NOT NULL AS here,
  EXISTS (SELECT 1 FROM json_each(s.card, CASE s.kind WHEN 'steps' THEN '$.steps' ELSE '$.parts' END) AS part
    WHERE part.value ->> 'drawing' IS NOT NULL OR part.value ->> 'sourceId' IS NOT NULL) AS drawn,
  (SELECT json_group_array(json_object('id', v.id, 'note', COALESCE(v.versionNote, v.reason), 'at', COALESCE(v.madeOn,
      (SELECT t.startedAt FROM attachments a JOIN turns t ON t.id = a.turnId WHERE a.id = v.attachmentId), v.savedAt)))
    FROM sources v WHERE EXISTS (SELECT 1 FROM sources o WHERE o.versionOf = s.id) AND (v.versionOf = s.id OR v.id = s.id)) AS versions,
  CASE WHEN s.spaceId <> $space THEN COALESCE(spaces.deletedName, spaces.name) END AS "from"`;
const SOURCES = `sources s JOIN spaces ON spaces.id = s.spaceId
  LEFT JOIN attachments ON attachments.id = s.attachmentId
  LEFT JOIN shelves ON shelves.sourceId = s.id AND shelves.spaceId = $space`;
// A deleted source, or one from a deleted space, lives on for as long as another space has it.
const DELETED_SPACES = "(SELECT id FROM spaces WHERE deletedAt IS NOT NULL)";
const ALIVE = `((s.deletedAt IS NULL AND s.spaceId NOT IN ${DELETED_SPACES})
  OR s.id IN (SELECT sourceId FROM shared WHERE spaceId NOT IN ${DELETED_SPACES}))`;
const TURN =
  "id, spaceId, question, about, status, steps, answer, cards, sourceIds, error, planLimit, usage, workers, repeat, startedAt, finishedAt";

/** Such as a day that the user corrected. It has no time, so no zone can move it. */
const isDayOnly = (moment: string) => moment.length === 10;

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const sameLabel = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const toSource = ({
  labels,
  here,
  hasCopy,
  waiting,
  imageType,
  drawn,
  pictures,
  versions,
  ...row
}: SourceRow): Source => ({
  ...row,
  versions: (JSON.parse(versions) as Version[]).toSorted((a, b) => (a.at < b.at ? -1 : 1)),
  labels: JSON.parse(labels),
  here: !!here,
  hasCopy: !!hasCopy || versions !== "[]",
  waiting: !!waiting,
  hasImage: imageType !== null || !!drawn,
  pictures: JSON.parse(pictures),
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

export const hasPicture = (source: Source, number: number) =>
  Number.isInteger(number) && number > 0 && number <= picturesIn(source);

/** The pages of a PDF, the versions of the user's own work, or the pictures inside a page. */
export const picturesIn = (source: Source) =>
  source.pages ?? (source.versions.length || source.pictures.length);

const sourceKey = (spaceId: string, id: string, kind: string) => `sources/${spaceId}/${id}.${kind}`;
const attachmentKey = (spaceId: string, id: string) => `attachments/${spaceId}/${id}`;

/** Spaces, sources and conversations. Facts live in SQLite; the readable copies are plain files the user can open. */
export class Store {
  #db: Database;

  readonly files: Files;

  /** With a bucket, files move there. The database always stays in `dir`. */
  constructor(dir: string, bucket: Bucket | null = null) {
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
    // A shared source stays one row and one file, so an update reaches every space that has it.
    if (version < 6) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN cardId TEXT;
        ALTER TABLE sources ADD COLUMN card TEXT;
        CREATE TABLE shared (
          spaceId TEXT NOT NULL REFERENCES spaces(id), sourceId TEXT NOT NULL REFERENCES sources(id), folder TEXT,
          addedAt TEXT NOT NULL, PRIMARY KEY (spaceId, sourceId));
        CREATE VIEW shelves AS
          SELECT spaceId, id AS sourceId, folder, savedAt AS addedAt FROM sources
          UNION ALL SELECT spaceId, sourceId, folder, addedAt FROM shared;
        PRAGMA user_version = 6;
        COMMIT;
      `);
    }
    if (version < 7) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN deletedAt TEXT;
        DROP VIEW shelves;
        CREATE VIEW shelves AS
          SELECT spaceId, id AS sourceId, folder, savedAt AS addedAt FROM sources WHERE deletedAt IS NULL
          UNION ALL SELECT spaceId, sourceId, folder, addedAt FROM shared;
        PRAGMA user_version = 7;
        COMMIT;
      `);
    }
    if (version < 8) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE inbox (
          id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), url TEXT NOT NULL, title TEXT NOT NULL,
          reason TEXT NOT NULL, foundAt TEXT NOT NULL, dismissedAt TEXT, UNIQUE (spaceId, url));
        PRAGMA user_version = 8;
        COMMIT;
      `);
    }
    if (version < 9) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE roadmaps (spaceId TEXT PRIMARY KEY REFERENCES spaces(id), roadmap TEXT NOT NULL);
        PRAGMA user_version = 9;
        COMMIT;
      `);
    }
    // The name is free again at once, so the old one moves to deletedName.
    if (version < 10) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE spaces ADD COLUMN deletedAt TEXT;
        ALTER TABLE spaces ADD COLUMN deletedName TEXT;
        PRAGMA user_version = 10;
        COMMIT;
      `);
    }
    // Every space made before this was for learning. The user can change it.
    if (version < 11) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE spaces ADD COLUMN purpose TEXT NOT NULL DEFAULT 'learn';
        PRAGMA user_version = 11;
        COMMIT;
      `);
    }
    // Holds the name of a ready set, or the whole set when the agent researched it.
    if (version < 12) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE teaching (spaceId TEXT PRIMARY KEY REFERENCES spaces(id), rules TEXT NOT NULL);
        PRAGMA user_version = 12;
        COMMIT;
      `);
    }
    if (version < 13) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE library (id TEXT NOT NULL);
        INSERT INTO library VALUES (lower(hex(randomblob(16))));
        PRAGMA user_version = 13;
        COMMIT;
      `);
    }
    if (version < 14) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN pictures TEXT NOT NULL DEFAULT '[]';
        PRAGMA user_version = 14;
        COMMIT;
      `);
    }
    if (version < 15) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE signIns (key TEXT PRIMARY KEY, until TEXT NOT NULL);
        PRAGMA user_version = 15;
        COMMIT;
      `);
    }
    // A prompt waits as a turn that has not started. Its files are already kept like those of any turn.
    if (version < 16) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE turns ADD COLUMN skill TEXT;
        ALTER TABLE turns ADD COLUMN choice TEXT;
        ALTER TABLE spaces ADD COLUMN queuePause TEXT;
        PRAGMA user_version = 16;
        COMMIT;
      `);
    }
    // When a roadmap last moved. For older ones nobody knows, so they count from this update.
    if (version < 17) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE roadmaps ADD COLUMN movedAt TEXT;
        UPDATE roadmaps SET movedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
        PRAGMA user_version = 17;
        COMMIT;
      `);
    }
    if (version < 18) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN original TEXT;
        ALTER TABLE sources ADD COLUMN pages INTEGER;
        ALTER TABLE sources ADD COLUMN fileHash TEXT;
        PRAGMA user_version = 18;
        COMMIT;
      `);
    }
    if (version < 19) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE workers (
          id TEXT PRIMARY KEY, spaceId TEXT NOT NULL, title TEXT NOT NULL, brief TEXT NOT NULL, skill TEXT,
          choice TEXT NOT NULL, main TEXT NOT NULL, status TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]',
          report TEXT, error TEXT, usage TEXT, tell TEXT NOT NULL DEFAULT 'auto', dismissed INTEGER NOT NULL DEFAULT 0,
          startedAt TEXT, finishedAt TEXT
        );
        ALTER TABLE library ADD COLUMN workers TEXT NOT NULL DEFAULT '{"max":2,"model":null,"effort":null}';
        ALTER TABLE turns ADD COLUMN workers TEXT NOT NULL DEFAULT '[]';
        PRAGMA user_version = 19;
        COMMIT;
      `);
    }
    if (version < 20) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE turns ADD COLUMN planLimit TEXT;
        PRAGMA user_version = 20;
        COMMIT;
      `);
    }
    if (version < 21) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN labelEdits TEXT NOT NULL DEFAULT '{"added":[],"removed":[]}';
        PRAGMA user_version = 21;
        COMMIT;
      `);
    }
    if (version < 22) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE spaces ADD COLUMN told TEXT NOT NULL DEFAULT '{}';
        PRAGMA user_version = 22;
        COMMIT;
      `);
    }
    if (version < 23) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE turns ADD COLUMN about TEXT NOT NULL DEFAULT '[]';
        PRAGMA user_version = 23;
        COMMIT;
      `);
    }
    if (version < 24) {
      // Gemini's reused tokens were missing from what it read, so its new tokens could be below zero.
      const fix = (table: string) => `
        UPDATE ${table} SET usage = json_set(usage, '$.tokens.read', usage ->> '$.tokens.read' + (usage ->> '$.tokens.cached'))
        WHERE usage ->> '$.model' LIKE 'gemini%' AND usage ->> '$.tokens.read' IS NOT NULL;`;
      this.#db.exec(`BEGIN; ${fix("turns")} ${fix("workers")} PRAGMA user_version = 24; COMMIT;`);
    }
    if (version < 25) {
      this.#db.exec(`
        BEGIN;
        CREATE TABLE vacancies (
          id TEXT PRIMARY KEY, spaceId TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL,
          checked INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'new', note TEXT,
          foundAt TEXT NOT NULL, closedAt TEXT, UNIQUE (spaceId, key)
        );
        CREATE TABLE schedules (
          id TEXT PRIMARY KEY, spaceId TEXT NOT NULL, title TEXT NOT NULL, brief TEXT NOT NULL, skill TEXT,
          days TEXT NOT NULL, time TEXT NOT NULL, zone TEXT NOT NULL, paused INTEGER NOT NULL, main TEXT NOT NULL,
          nextAt TEXT, startAt TEXT, waits TEXT, lastAt TEXT
        );
        ALTER TABLE workers ADD COLUMN schedule TEXT;
        ALTER TABLE library ADD COLUMN zone TEXT NOT NULL DEFAULT 'UTC';
        PRAGMA user_version = 25;
        COMMIT;
      `);
    }
    if (version < 26) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE attachments ADD COLUMN mime TEXT;
        ALTER TABLE spaces ADD COLUMN read TEXT;
        PRAGMA user_version = 26;
        COMMIT;
      `);
    }
    if (version < 27) {
      this.#db.exec(`
        BEGIN;
        ALTER TABLE schedules ADD COLUMN rule TEXT NOT NULL DEFAULT '';
        UPDATE schedules SET rule = json_object('every', 'week', 'days', json(days), 'time', time);
        ALTER TABLE schedules DROP COLUMN days;
        ALTER TABLE schedules DROP COLUMN time;
        ALTER TABLE schedules ADD COLUMN background INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE turns ADD COLUMN repeat TEXT;
        ALTER TABLE spaces ADD COLUMN seenAt TEXT NOT NULL DEFAULT '';
        ALTER TABLE spaces ADD COLUMN rules TEXT NOT NULL DEFAULT '';
        PRAGMA user_version = 27;
        COMMIT;
      `);
    }
    if (version < 28)
      this.#db.exec(`
        BEGIN;
        CREATE TABLE practice (
          spaceId TEXT NOT NULL REFERENCES spaces(id), skill TEXT NOT NULL COLLATE NOCASE, state TEXT NOT NULL,
          PRIMARY KEY (spaceId, skill)
        );
        PRAGMA user_version = 28;
        COMMIT;
      `);
    if (version < 29)
      this.#db.exec(`
        BEGIN;
        ALTER TABLE workers ADD COLUMN team TEXT;
        ALTER TABLE workers ADD COLUMN claims TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE sources ADD COLUMN claims TEXT NOT NULL DEFAULT '[]';
        PRAGMA user_version = 29;
        COMMIT;
      `);
    if (version < 30)
      this.#db.exec(`
        BEGIN;
        CREATE TABLE tables (
          id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), name TEXT NOT NULL, data TEXT NOT NULL,
          changedAt TEXT NOT NULL, deletedAt TEXT
        );
        CREATE TABLE tableChanges (
          id TEXT PRIMARY KEY, tableId TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE, undo TEXT NOT NULL,
          byAgent INTEGER NOT NULL
        );
        PRAGMA user_version = 30;
        COMMIT;
      `);
    // A roadmap becomes the first plan of its space, and keeps the id of the space so old answers still find it.
    if (version < 31)
      this.#db.transaction(() => {
        this.#db.exec(`CREATE TABLE plans (
          id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), data TEXT NOT NULL,
          movedAt TEXT NOT NULL, deletedAt TEXT)`);
        const old = this.#db.query("SELECT spaceId, roadmap, movedAt FROM roadmaps").all() as {
          spaceId: string;
          roadmap: string;
          movedAt: string;
        }[];
        for (const { spaceId, roadmap, movedAt } of old) {
          const { draft, ...now } = JSON.parse(roadmap) as OldRoadmap & {
            draft?: { old: OldRoadmap | null };
          };
          const plan: Plan = {
            id: spaceId,
            ...fromRoadmap(now),
            ...(draft && { draft: { old: draft.old && fromRoadmap(draft.old) } }),
          };
          this.#db
            .query("INSERT INTO plans (id, spaceId, data, movedAt) VALUES (?, ?, ?, ?)")
            .run(plan.id, spaceId, JSON.stringify(plan), movedAt);
        }
        this.#db.exec("DROP TABLE roadmaps; PRAGMA user_version = 31");
      })();
    // A removed link keeps its row, so the agent does not make it again.
    if (version < 32)
      this.#db.exec(`
        BEGIN;
        CREATE TABLE links (
          spaceId TEXT NOT NULL REFERENCES spaces(id), fromId TEXT NOT NULL REFERENCES sources(id),
          toId TEXT NOT NULL REFERENCES sources(id), kind TEXT NOT NULL, onFrom TEXT NOT NULL, onTo TEXT NOT NULL,
          removed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (spaceId, fromId, toId)
        );
        PRAGMA user_version = 32;
        COMMIT;
      `);
    // 1 waits for the user's PC, 0 was tried through it, and NULL never was.
    if (version < 33)
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN waiting INTEGER;
        PRAGMA user_version = 33;
        COMMIT;
      `);
    // A version is a source of its own inside another one, so it can come out again as it was.
    if (version < 34)
      this.#db.exec(`
        BEGIN;
        ALTER TABLE sources ADD COLUMN versionOf TEXT;
        ALTER TABLE sources ADD COLUMN versionNote TEXT;
        ALTER TABLE sources ADD COLUMN madeOn TEXT;
        CREATE INDEX versionsOf ON sources (versionOf);
        DROP VIEW shelves;
        CREATE VIEW shelves AS
          SELECT spaceId, id AS sourceId, folder, savedAt AS addedAt FROM sources
            WHERE deletedAt IS NULL AND versionOf IS NULL
          UNION ALL SELECT spaceId, sourceId, folder, addedAt FROM shared;
        PRAGMA user_version = 34;
        COMMIT;
      `);
    const { id } = this.#db.query("SELECT id FROM library").get() as { id: string };
    this.files = new Files(dir, bucket, id);
    this.#eraseSpaces(daysAgo(KEEP_DELETED_DAYS));
    this.#eraseSources("deletedAt < ?", daysAgo(KEEP_DELETED_DAYS));
    this.#eraseTables("deletedAt < ?", daysAgo(KEEP_DELETED_DAYS));
    this.#db.query("DELETE FROM plans WHERE deletedAt < ?").run(daysAgo(KEEP_DELETED_DAYS));
    // A dismissed find keeps its row, so the agent never offers it again.
    this.#db
      .query("DELETE FROM inbox WHERE dismissedAt IS NULL AND foundAt < ?")
      .run(daysAgo(KEEP_FINDS_DAYS));
    // Nothing can still be running when the program has just started.
    this.#db.exec("UPDATE turns SET status = 'stopped' WHERE status = 'running'");
    // Nothing uses the plan before the user is back, so these wait for a tap.
    this.#db.exec(
      `UPDATE workers SET status = 'failed', error = 'Co-Bench was started again before this was done.'
         WHERE status IN ('waiting', 'running');
       UPDATE workers SET tell = 'tap' WHERE status = 'done' AND tell = 'auto';`,
    );
    this.#db.exec(
      "UPDATE spaces SET queuePause = 'restarted' WHERE id IN (SELECT spaceId FROM turns WHERE status = 'waiting')",
    );
    // Canceled prompts were only kept for Undo.
    const canceled = this.#db
      .query("SELECT id, spaceId FROM turns WHERE status = 'canceled'")
      .all();
    for (const { id: turnId, spaceId } of canceled as { id: string; spaceId: string }[]) {
      this.#dropAttachments(turnId, spaceId);
      this.#db.query("DELETE FROM turns WHERE id = ?").run(turnId);
    }
  }

  addSignIn(key: string, until: Date) {
    this.#db.query("DELETE FROM signIns WHERE until < ?").run(new Date().toISOString());
    this.#db.query("INSERT INTO signIns VALUES (?, ?)").run(key, until.toISOString());
  }

  isSignedIn(key: string): boolean {
    return !!this.#db
      .query("SELECT 1 FROM signIns WHERE key = ? AND until > ?")
      .get(key, new Date().toISOString());
  }

  endSignIn(key: string) {
    this.#db.query("DELETE FROM signIns WHERE key = ?").run(key);
  }

  /** Grows with every change since the program started. */
  changes(): number {
    return (this.#db.query("SELECT total_changes() AS n").get() as { n: number }).n;
  }

  /** The whole database as it is now. */
  copy(): Uint8Array {
    return this.#db.serialize();
  }

  close() {
    this.#db.close();
  }

  spaces(): Space[] {
    return this.#db
      .query("SELECT id, name, purpose FROM spaces WHERE deletedAt IS NULL ORDER BY rowid")
      .all() as Space[];
  }

  /** Also finds a deleted space, because other spaces can still use its sources. */
  space(id: string): Space | null {
    return this.#db
      .query("SELECT id, COALESCE(deletedName, name) AS name, purpose FROM spaces WHERE id = ?")
      .get(id) as Space | null;
  }

  /** The last one deleted comes first. */
  deletedSpaces(): Space[] {
    return this.#db
      .query(
        "SELECT id, deletedName AS name, purpose FROM spaces WHERE deletedAt >= ? ORDER BY deletedAt DESC",
      )
      .all(daysAgo(KEEP_DELETED_DAYS)) as Space[];
  }

  deleteSpace(id: string) {
    this.#db
      .query(
        "UPDATE spaces SET deletedAt = ?, deletedName = name, name = id WHERE id = ? AND deletedAt IS NULL",
      )
      .run(new Date().toISOString(), id);
  }

  /** When a new space took the name, the old one comes back as "Drawing 2". */
  restoreSpace({ id, name }: Pick<Space, "id" | "name">) {
    const taken = new Set(this.spaces().map((s) => s.name.toLowerCase()));
    let free = name;
    for (let i = 2; taken.has(free.toLowerCase()); i++) free = `${name} ${i}`;
    this.#db
      .query(
        "UPDATE spaces SET name = ?, deletedAt = NULL, deletedName = NULL WHERE id = ? AND deletedAt IS NOT NULL",
      )
      .run(free, id);
  }

  /** Empties old deleted spaces. A source that another space has stays, with its file. */
  #eraseSpaces(before: string) {
    const old = this.#db
      .query("SELECT id, deletedAt FROM spaces WHERE deletedAt < ?")
      .all(before) as { id: string; deletedAt: string }[];
    for (const { id, deletedAt } of old) {
      this.#db.query("DELETE FROM shared WHERE spaceId = ?").run(id);
      this.#db
        .query("UPDATE sources SET deletedAt = ? WHERE spaceId = ? AND deletedAt IS NULL")
        .run(deletedAt, id);
      this.#eraseSources("spaceId = ?", id);
      const files = this.#db
        .query(
          `SELECT id FROM attachments WHERE spaceId = ?
           AND id NOT IN (SELECT attachmentId FROM sources WHERE attachmentId IS NOT NULL)`,
        )
        .all(id) as { id: string }[];
      for (const file of files) {
        this.#db.query("DELETE FROM attachments WHERE id = ?").run(file.id);
        this.files.remove(attachmentKey(id, file.id));
      }
      this.#db
        .query("DELETE FROM turns WHERE spaceId = ? AND id NOT IN (SELECT turnId FROM attachments)")
        .run(id);
      this.#eraseTables("spaceId = ?", id);
      for (const table of [
        "facts",
        "inbox",
        "plans",
        "teaching",
        "workers",
        "vacancies",
        "schedules",
        "practice",
        "links",
      ])
        this.#db.query(`DELETE FROM ${table} WHERE spaceId = ?`).run(id);
      this.#db
        .query("DELETE FROM spaces WHERE id = ? AND id NOT IN (SELECT spaceId FROM sources)")
        .run(id);
    }
  }

  /** Returns the existing space, with its own purpose, when the name is taken. */
  createSpace(name: string, purpose: SpacePurpose): Space {
    this.#db
      .query("INSERT OR IGNORE INTO spaces (id, name, purpose) VALUES (?, ?, ?)")
      .run(randomUUID(), name, purpose);
    return this.#db.query("SELECT id, name, purpose FROM spaces WHERE name = ?").get(name) as Space;
  }

  setPurpose(id: string, purpose: SpacePurpose) {
    this.#db.query("UPDATE spaces SET purpose = ? WHERE id = ?").run(purpose, id);
  }

  rules(id: string): string {
    return (this.#db.query("SELECT rules FROM spaces WHERE id = ?").get(id) as { rules: string })
      .rules;
  }

  setRules(id: string, rules: string) {
    this.#db.query("UPDATE spaces SET rules = ? WHERE id = ?").run(rules, id);
  }

  /** The user has its conversation in front of them now. */
  setSeen(id: string) {
    this.#db.query("UPDATE spaces SET seenAt = ? WHERE id = ?").run(new Date().toISOString(), id);
  }

  /** What schedules had answered and the user has not looked at, oldest first. */
  unseen(spaceId: string): NonNullable<Turn["repeat"]>[] {
    const rows = this.#db
      .query(
        `SELECT repeat FROM turns WHERE spaceId = ? AND repeat IS NOT NULL AND status = 'done'
         AND finishedAt > (SELECT seenAt FROM spaces WHERE id = spaceId) ORDER BY rowid`,
      )
      .all(spaceId) as { repeat: string }[];
    return rows.map((row) => JSON.parse(row.repeat));
  }

  /** Every space at a glance, the one used last first. */
  overview(): SpaceSummary[] {
    const active = this.#db.query(
      `SELECT MAX(startedAt) AS usedAt, COALESCE(MAX(status = 'running'), 0) AS answering
       FROM turns WHERE spaceId = ?`,
    );
    return this.spaces()
      .map((space) => {
        const sources = this.sources(space.id);
        const { usedAt, answering } = active.get(space.id) as {
          usedAt: string | null;
          answering: number;
        };
        const folders = Map.groupBy(
          sources.filter((s) => s.folder !== null),
          (s) => topFolder(s.folder!),
        );
        return {
          space,
          sources: sources.length,
          folders: [...folders]
            .map(([name, inside]) => ({ name, sources: inside.length }))
            .toSorted((a, b) => b.sources - a.sources),
          covers: sources
            .filter((s) => s.hasImage)
            .slice(0, 4)
            .map(({ id, spaceId, cardId, versions }) => ({ id, spaceId, cardId, versions })),
          inbox: this.inbox(space.id).length,
          plans: this.plans(space.id),
          usedAt,
          unseen: [...new Set(this.unseen(space.id).map((r) => r.title))],
          due: this.practice(space.id).filter((p) => isDue(p, this.today())).length,
          answering: !!answering,
          workers: this.workers(space.id).filter((w) => w.status === "running").length,
        };
      })
      .toSorted((a, b) => (b.usedAt ?? "").localeCompare(a.usedAt ?? ""));
  }

  view(space: Space): Omit<SpaceView, "pc"> {
    return {
      space,
      sources: this.sources(space.id),
      deleted: this.deleted(space.id),
      inbox: this.inbox(space.id),
      plans: this.plans(space.id),
      deletedPlans: this.deletedPlans(space.id),
      stuck: this.stuck(space.id),
      teaching: this.teaching(space.id),
      rules: this.rules(space.id),
      turns: this.turns(space.id),
      queue: this.queue(space.id),
      workers: this.workers(space.id),
      workerSettings: this.workerSettings(),
      jobs: this.jobs(space.id),
      schedules: this.schedules(space.id),
      facts: this.facts(space.id),
      practice: this.practice(space.id),
      tables: this.tables(space.id),
      deletedTables: this.deletedTables(space.id),
      today: this.today(),
    };
  }

  tables(spaceId: string): Table[] {
    return (
      this.#db
        .query(
          "SELECT * FROM tables WHERE spaceId = ? AND deletedAt IS NULL ORDER BY changedAt DESC, rowid DESC",
        )
        .all(spaceId) as TableRow[]
    ).map((row) => this.#toTable(row));
  }

  table(spaceId: string, id: string): Table | null {
    const row = this.#db
      .query("SELECT * FROM tables WHERE spaceId = ? AND id = ? AND deletedAt IS NULL")
      .get(spaceId, id) as TableRow | null;
    return row && this.#toTable(row);
  }

  #toTable({ id, name, data, changedAt }: TableRow): Table {
    const changes = this.#db
      .query("SELECT id FROM tableChanges WHERE tableId = ? AND byAgent")
      .all(id) as { id: string }[];
    return { id, name, changedAt, ...JSON.parse(data), undoable: changes.map((c) => c.id) };
  }

  deletedTables(spaceId: string): Pick<Table, "id" | "name">[] {
    return this.#db
      .query(
        "SELECT id, name FROM tables WHERE spaceId = ? AND deletedAt IS NOT NULL ORDER BY deletedAt DESC",
      )
      .all(spaceId) as Pick<Table, "id" | "name">[];
  }

  addTable(
    spaceId: string,
    { name, columns, rows }: Pick<Table, "name" | "columns" | "rows">,
  ): Table {
    if (this.tables(spaceId).length >= MAX_TABLES)
      throw new TableError(`A space has ${MAX_TABLES} tables at most. Delete one first.`);
    const id = randomUUID();
    this.#db
      .query("INSERT INTO tables (id, spaceId, name, data, changedAt) VALUES (?, ?, ?, ?, ?)")
      .run(id, spaceId, name, JSON.stringify({ columns, rows }), new Date().toISOString());
    return this.table(spaceId, id)!;
  }

  /** Returns the id that takes it back. */
  editTable(spaceId: string, id: string, edits: Edit[], byAgent = false): string {
    return this.#db.transaction(() => {
      const table = this.table(spaceId, id);
      if (!table) throw new TableError("That table is gone.");
      const { after, undo } = applyEdits(table, edits, { fresh: byAgent });
      this.#writeTable(id, after);
      const change = randomUUID();
      this.#db
        .query("INSERT INTO tableChanges VALUES (?, ?, ?, ?)")
        .run(change, id, JSON.stringify(undo), Number(byAgent));
      this.#db
        .query(
          `DELETE FROM tableChanges WHERE tableId = ?1 AND rowid NOT IN
             (SELECT rowid FROM tableChanges WHERE tableId = ?1 ORDER BY rowid DESC LIMIT ?2)`,
        )
        .run(id, KEEP_CHANGES);
      return change;
    })();
  }

  #writeTable(id: string, { name, columns, rows }: Pick<Table, "name" | "columns" | "rows">) {
    this.#db
      .query("UPDATE tables SET name = ?, data = ?, changedAt = ? WHERE id = ?")
      .run(name, JSON.stringify({ columns, rows }), new Date().toISOString(), id);
  }

  /** The newest first. Returns false when none of them can be taken back anymore. */
  undoTable(spaceId: string, changes: string[]): boolean {
    return this.#db.transaction(() => {
      let found = false;
      for (const change of changes.toReversed()) {
        const row = this.#db
          .query("SELECT tableId, undo FROM tableChanges WHERE id = ?")
          .get(change) as { tableId: string; undo: string } | null;
        const table = row && this.table(spaceId, row.tableId);
        if (!table) continue;
        this.#writeTable(
          table.id,
          applyEdits(table, JSON.parse(row.undo), { forgiving: true }).after,
        );
        this.#db.query("DELETE FROM tableChanges WHERE id = ?").run(change);
        found = true;
      }
      return found;
    })();
  }

  deleteTable(spaceId: string, id: string): boolean {
    return (
      this.#db
        .query("UPDATE tables SET deletedAt = ? WHERE spaceId = ? AND id = ? AND deletedAt IS NULL")
        .run(new Date().toISOString(), spaceId, id).changes > 0
    );
  }

  restoreTable(spaceId: string, id: string): boolean {
    return (
      this.#db
        .query("UPDATE tables SET deletedAt = NULL WHERE spaceId = ? AND id = ?")
        .run(spaceId, id).changes > 0
    );
  }

  /** The user looked at it, so nothing in it is new anymore. */
  seeTable(spaceId: string, id: string) {
    const table = this.table(spaceId, id);
    if (!table?.rows.some((r) => r.fresh)) return;
    const rows = table.rows.map((r) => ({ ...r, fresh: false }));
    this.#db
      .query("UPDATE tables SET data = ? WHERE id = ?")
      .run(JSON.stringify({ columns: table.columns, rows }), id);
  }

  #eraseTables(where: string, value: string) {
    this.#db
      .query(`DELETE FROM tableChanges WHERE tableId IN (SELECT id FROM tables WHERE ${where})`)
      .run(value);
    this.#db.query(`DELETE FROM tables WHERE ${where}`).run(value);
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

  session(spaceId: string): { sessionId: string | null; told: Told; read: Read | null } {
    const { sessionId, told, read } = this.#db
      .query("SELECT sessionId, told, read FROM spaces WHERE id = ?")
      .get(spaceId) as { sessionId: string | null; told: string; read: string | null };
    return { sessionId, told: JSON.parse(told), read: read === null ? null : JSON.parse(read) };
  }

  /** Another conversation has been told nothing yet. */
  setSession(spaceId: string, sessionId: string | null) {
    this.#db
      .query(
        "UPDATE spaces SET sessionId = ?, told = '{}', read = NULL WHERE id = ? AND sessionId IS NOT ?",
      )
      .run(sessionId, spaceId, sessionId);
  }

  setTold(spaceId: string, told: Told) {
    this.#db.query("UPDATE spaces SET told = ? WHERE id = ?").run(JSON.stringify(told), spaceId);
  }

  setRead(spaceId: string, read: Read) {
    this.#db.query("UPDATE spaces SET read = ? WHERE id = ?").run(JSON.stringify(read), spaceId);
  }

  #find(space: string, where: string, value?: string): Source[] {
    const rows = this.#db
      .query(
        `SELECT ${SOURCE} FROM ${SOURCES} WHERE ${ALIVE} AND ${where}
        ORDER BY here DESC, shelves.addedAt DESC, s.rowid DESC`,
      )
      .all({ $space: space, ...(value !== undefined && { $value: value }) });
    return (rows as SourceRow[]).map(toSource);
  }

  /** This space's library, newest first. */
  sources(spaceId: string): Source[] {
    return this.#find(spaceId, "shelves.sourceId IS NOT NULL");
  }

  /** Any space's source, as this space sees it. The id of a version gives the source it belongs to. */
  source(spaceId: string, id: string): Source | null {
    const whole = "s.id = (SELECT COALESCE(versionOf, id) FROM sources WHERE id = $value)";
    return this.#find(spaceId, whole, id)[0] ?? null;
  }

  /**
   * Puts a saved picture into another source as a version of the same work, with the versions it has itself. For one that is
   * in there already, this changes what is given. `reason` is about the work as a whole.
   */
  setVersion(
    spaceId: string,
    of: string,
    id: string,
    { note, day, reason }: { note?: string; day?: string; reason?: string } = {},
  ) {
    this.#db.transaction(() => {
      if (id !== of) {
        // Who has the one picture gets the whole work.
        this.#db
          .query(
            `INSERT OR IGNORE INTO shared (spaceId, sourceId, folder, addedAt)
             SELECT spaceId, $of, folder, addedAt FROM shared WHERE sourceId = $id`,
          )
          .run({ $of: of, $id: id });
        this.#db.query("DELETE FROM shared WHERE sourceId = ?").run(id);
        this.#db
          .query(
            "UPDATE sources SET versionOf = $of WHERE spaceId = $space AND $id IN (id, versionOf)",
          )
          .run({ $of: of, $id: id, $space: spaceId });
      }
      this.#db
        .query(
          "UPDATE sources SET versionNote = COALESCE(?, versionNote), madeOn = COALESCE(?, madeOn) WHERE id = ?",
        )
        .run(note ?? null, day ?? null, id);
      if (reason)
        this.#db
          .query(
            "UPDATE sources SET versionNote = COALESCE(versionNote, reason), reason = ? WHERE id = ?",
          )
          .run(reason, of);
    })();
  }

  /** Makes a version a source of its own again, in the same folder. False when it is not in there. */
  takeOutVersion(spaceId: string, of: string, id: string): boolean {
    return (
      this.#db
        .query(
          `UPDATE sources SET versionOf = NULL, (folder, labels) = (SELECT folder, labels FROM sources WHERE id = $of)
           WHERE spaceId = $space AND id = $id AND versionOf = $of`,
        )
        .run({ $of: of, $id: id, $space: spaceId }).changes > 0
    );
  }

  /** The one in this space's library, or else one that another space saved. */
  sourceByUrl(spaceId: string, url: string): Source | null {
    return this.#find(spaceId, "s.url = $value", canonicalUrl(url))[0] ?? null;
  }

  /** How this space's subject is taught. A ready set is read fresh, so it improves with the program. */
  teaching(spaceId: string): Teaching | null {
    const row = this.#db.query("SELECT rules FROM teaching WHERE spaceId = ?").get(spaceId) as {
      rules: string;
    } | null;
    if (!row) return null;
    const saved = JSON.parse(row.rules) as Teaching | ReadySubject;
    return typeof saved === "string" ? readyTeaching(saved) : saved;
  }

  setTeaching(spaceId: string, teaching: Teaching | ReadySubject) {
    this.#db
      .query("INSERT OR REPLACE INTO teaching (spaceId, rules) VALUES (?, ?)")
      .run(spaceId, JSON.stringify(teaching));
  }

  /** The newest first. */
  plans(spaceId: string): Plan[] {
    return (
      this.#db
        .query("SELECT data FROM plans WHERE spaceId = ? AND deletedAt IS NULL ORDER BY rowid DESC")
        .all(spaceId) as { data: string }[]
    ).map(({ data }) => JSON.parse(data) as Plan);
  }

  plan(spaceId: string, id: string): Plan | null {
    return this.plans(spaceId).find((p) => p.id === id) ?? null;
  }

  /** The plan that holds this task. */
  planWith(spaceId: string, taskId: string): Plan | null {
    return this.plans(spaceId).find((p) => tasksOf(p).some((t) => t.id === taskId)) ?? null;
  }

  deletedPlans(spaceId: string): Pick<Plan, "id" | "goal">[] {
    return (
      this.#db
        .query(
          "SELECT data FROM plans WHERE spaceId = ? AND deletedAt IS NOT NULL ORDER BY deletedAt DESC",
        )
        .all(spaceId) as { data: string }[]
    ).map(({ data }) => {
      const { id, goal } = JSON.parse(data) as Plan;
      return { id, goal };
    });
  }

  addPlan(spaceId: string, content: Omit<Plan, "id">): Plan {
    if (this.plans(spaceId).length >= MAX_PLANS)
      throw new PlanError(`A space has ${MAX_PLANS} plans at most. Delete one first.`);
    const plan = { ...content, id: randomUUID() };
    this.#db
      .query("INSERT INTO plans (id, spaceId, data, movedAt) VALUES (?, ?, ?, ?)")
      .run(plan.id, spaceId, JSON.stringify(plan), new Date().toISOString());
    return plan;
  }

  /** Every change counts as movement, so the days until Co-Bench asks start again. */
  savePlan(plan: Plan) {
    this.#db
      .query("UPDATE plans SET data = ?, movedAt = ? WHERE id = ?")
      .run(JSON.stringify(plan), new Date().toISOString(), plan.id);
  }

  /** `mine` is true when the user does it. */
  editPlan(spaceId: string, id: string, edits: PlanEdit[], mine: boolean): Plan {
    return this.#db.transaction(() => {
      const plan = this.plan(spaceId, id);
      if (!plan) throw new PlanError("That plan is gone.");
      const { after } = editPlan(plan, edits, { mine });
      this.savePlan(after);
      return after;
    })();
  }

  deletePlan(spaceId: string, id: string): boolean {
    return (
      this.#db
        .query("UPDATE plans SET deletedAt = ? WHERE spaceId = ? AND id = ? AND deletedAt IS NULL")
        .run(new Date().toISOString(), spaceId, id).changes > 0
    );
  }

  restorePlan(spaceId: string, id: string): boolean {
    return (
      this.#db
        .query("UPDATE plans SET deletedAt = NULL WHERE spaceId = ? AND id = ?")
        .run(spaceId, id).changes > 0
    );
  }

  /** Ends a draft: the user takes the new one, or goes back to the one before it. */
  settlePlan(spaceId: string, id: string, use: "new" | "old"): boolean {
    const { draft, ...plan } = this.plan(spaceId, id) ?? {};
    if (!draft) return false;
    const next = use === "new" ? (plan as Plan) : draft.old && { ...draft.old, id };
    if (!next) return false;
    this.savePlan(next);
    return true;
  }

  /** The learning plan that moved last. Other plans have days to keep them going. */
  stuck(spaceId: string): Stuck | null {
    const last = this.#db
      .query(
        "SELECT data, movedAt FROM plans WHERE spaceId = ? AND deletedAt IS NULL ORDER BY movedAt DESC",
      )
      .all(spaceId) as { data: string; movedAt: string }[];
    for (const { data, movedAt } of last) {
      const plan = JSON.parse(data) as Plan;
      if (!plan.learning || plan.draft) continue;
      const task = currentStage(plan)?.tasks.find((t) => !t.done);
      if (!task) continue;
      const days = Math.floor((Date.now() - Date.parse(movedAt)) / 86_400_000);
      return days >= STUCK_DAYS && !task.asked && !task.wait ? { task, days } : null;
    }
    return null;
  }

  /** The user answered or closed the question about this task. */
  stopAsking(spaceId: string, id: string): boolean {
    const plan = this.planWith(spaceId, id);
    if (!plan) return false;
    tasksOf(plan).find((t) => t.id === id)!.asked = true;
    this.savePlan(plan);
    return true;
  }

  /** Returns the tasks it found. */
  tickTasks(spaceId: string, ids: string[], done: boolean): Task[] {
    return this.plans(spaceId).flatMap((plan) => {
      const found = tasksOf(plan).filter((t) => ids.includes(t.id));
      const stages = plan.stages.map((stage) => ({
        ...stage,
        tasks: stage.tasks.map((t) => (found.includes(t) ? ticked(t, done) : t)),
      }));
      if (found.length) this.savePlan({ ...plan, stages });
      return found;
    });
  }

  /** The newest review of a task, and the message that held the work. */
  lastReview(spaceId: string, taskId: string): { turn: Turn; review: CardOf<"review"> } | null {
    for (const turn of this.turns(spaceId).toReversed())
      for (const card of turn.cards.toReversed())
        if (card.kind === "review" && card.taskId === taskId) return { turn, review: card };
    return null;
  }

  /** The days on which work for each task was reviewed. */
  reviewDays(spaceId: string): Map<string, string[]> {
    const days = new Map<string, string[]>();
    for (const turn of this.turns(spaceId))
      for (const card of turn.cards)
        if (card.kind === "review" && card.taskId && turn.startedAt)
          days.set(card.taskId, [...(days.get(card.taskId) ?? []), this.dayOf(turn.startedAt)]);
    return days;
  }

  /** What the user thought of their work on this task, when no review answered it yet. */
  selfReview(spaceId: string, taskId: string): SelfReview | null {
    for (const turn of this.turns(spaceId).toReversed()) {
      if (turn.cards.some((c) => c.kind === "review" && c.taskId === taskId)) return null;
      const self = turn.about.findLast((s) => s.self?.taskId === taskId)?.self;
      if (self) return { result: self.result, why: self.why };
    }
    return null;
  }

  inbox(spaceId: string): Find[] {
    return this.#db
      .query(
        `SELECT id, url, title, reason, foundAt FROM inbox WHERE spaceId = ? AND dismissedAt IS NULL
         ORDER BY rowid DESC`,
      )
      .all(spaceId) as Find[];
  }

  /** Returns false for a page the user already has, deleted or dismissed. */
  addFind(
    spaceId: string,
    { url, title, reason }: Pick<Find, "url" | "title" | "reason">,
  ): boolean {
    const link = canonicalUrl(url);
    const deleted = this.deleted(spaceId).some((s) => s.url === link);
    if (deleted || this.sourceByUrl(spaceId, link)?.here) return false;
    return (
      this.#db
        .query(
          "INSERT OR IGNORE INTO inbox (id, spaceId, url, title, reason, foundAt) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(randomUUID(), spaceId, link, title, reason, new Date().toISOString()).changes > 0
    );
  }

  dismissFinds(spaceId: string, ids: string[], dismissed: boolean) {
    const change = this.#db.query("UPDATE inbox SET dismissedAt = ? WHERE spaceId = ? AND id = ?");
    for (const id of ids) change.run(dismissed ? new Date().toISOString() : null, spaceId, id);
  }

  /** Once a page is in the library it no longer waits. */
  #pickFind(spaceId: string, url: string | null) {
    this.#db.query("DELETE FROM inbox WHERE spaceId = ? AND url = ?").run(spaceId, url);
  }

  /** Puts another space's source in this library too. Returns what is there when the same page already was. */
  share(spaceId: string, source: Source, folder: string | null): Source {
    if (source.spaceId === spaceId) {
      if (this.restore(spaceId, source.id) && folder)
        this.moveSources(spaceId, [source.id], folder);
      return this.source(spaceId, source.id)!;
    }
    this.#pickFind(spaceId, source.url);
    const twin = source.url === null ? null : this.sourceByUrl(spaceId, source.url);
    if (twin?.here) return twin;
    this.#db
      .query(
        "INSERT OR IGNORE INTO shared (spaceId, sourceId, folder, addedAt) VALUES (?, ?, ?, ?)",
      )
      .run(spaceId, source.id, this.#folderName(spaceId, folder), new Date().toISOString());
    return this.source(spaceId, source.id)!;
  }

  /** Takes a source out of this library. Other spaces that have it keep it. */
  remove(spaceId: string, id: string) {
    this.#db.query("DELETE FROM shared WHERE spaceId = ? AND sourceId = ?").run(spaceId, id);
    this.#db
      // The 30 days start again when the last space that had it lets go.
      .query(
        "UPDATE sources SET deletedAt = ? WHERE id = ? AND (spaceId = ? OR deletedAt IS NOT NULL)",
      )
      .run(new Date().toISOString(), id, spaceId);
  }

  /** What this space saved and then deleted, even when another space still has it. */
  deleted(spaceId: string): Source[] {
    const rows = this.#db
      .query(
        `SELECT ${SOURCE} FROM ${SOURCES} WHERE s.spaceId = $space AND s.versionOf IS NULL AND s.deletedAt >= $oldest
         ORDER BY s.deletedAt DESC, s.rowid DESC`,
      )
      .all({ $space: spaceId, $oldest: daysAgo(KEEP_DELETED_DAYS) });
    return (rows as SourceRow[]).map(toSource);
  }

  /** Undoes `remove`, also for a source that no space has any more. Returns false when it is gone for good. */
  putBack(spaceId: string, id: string): boolean {
    if (this.restore(spaceId, id)) return true;
    const source = this.source(spaceId, id);
    if (source) this.share(spaceId, source, null);
    else
      this.#db
        .query(
          "INSERT INTO shared (spaceId, sourceId, addedAt) SELECT ?, id, ? FROM sources WHERE id = ?",
        )
        .run(spaceId, new Date().toISOString(), id);
    return !!this.source(spaceId, id);
  }

  /** Returns false when this space did not delete it. */
  restore(spaceId: string, id: string): boolean {
    return (
      this.#db
        .query(
          "UPDATE sources SET deletedAt = NULL WHERE spaceId = ? AND id = ? AND deletedAt IS NOT NULL",
        )
        .run(spaceId, id).changes > 0
    );
  }

  /** Removes deleted sources and their files for good, unless another space still has them. */
  #eraseSources(where: string, ...values: string[]) {
    const gone = this.#db
      .query(
        `SELECT id, spaceId, json_array_length(pictures) AS pictures FROM sources
         WHERE deletedAt IS NOT NULL AND versionOf IS NULL AND id NOT IN (SELECT sourceId FROM shared) AND ${where}`,
      )
      .all(...values) as { id: string; spaceId: string; pictures: number }[];
    const versions = gone.flatMap(
      ({ id }) =>
        this.#db
          .query("SELECT id, spaceId, 0 AS pictures FROM sources WHERE versionOf = ?")
          .all(id) as typeof gone,
    );
    for (const { id, spaceId, pictures } of [...gone, ...versions]) {
      this.#db.query("DELETE FROM links WHERE ? IN (fromId, toId)").run(id);
      this.#db.query("DELETE FROM sources WHERE id = ?").run(id);
      const inside = Array.from({ length: pictures }, (_, i) => `picture-${i + 1}`);
      for (const kind of ["md", "image", "original", ...inside])
        this.files.remove(sourceKey(spaceId, id, kind));
    }
  }

  #whole = (spaceId: string, found: Source | undefined) =>
    found ? this.source(spaceId, found.id) : null;

  /** The same file sent again counts as the same source. */
  sourceByAttachment(spaceId: string, attachmentId: string): Source | null {
    const same = `s.spaceId = $space AND s.attachmentId IN (
      SELECT a.id FROM attachments a JOIN attachments b ON a.name = b.name AND a.size = b.size
      WHERE a.spaceId = $space AND b.id = $value)`;
    return this.#whole(spaceId, this.#find(spaceId, same, attachmentId)[0]);
  }

  /** Adding a file again gives the one that is already there, also from another space or from Recently deleted. */
  sourceByFile(spaceId: string, hash: string): Source | null {
    const found = this.#whole(
      spaceId,
      this.#find(spaceId, "s.fileHash = $value", hash).find((s) => this.source(spaceId, s.id)),
    );
    if (found) return found;
    const gone = this.#db
      .query("SELECT id FROM sources WHERE spaceId = ? AND fileHash = ?")
      .get(spaceId, hash) as { id: string } | null;
    return gone && this.restore(spaceId, gone.id) ? this.source(spaceId, gone.id) : null;
  }

  /** Saving a page twice keeps the first copy. */
  saveSource(spaceId: string, input: NewSource): Source {
    const existing = input.url === null ? null : this.sourceByUrl(spaceId, input.url);
    if (existing?.here) return existing;
    const id = randomUUID();
    const url = input.url === null ? null : canonicalUrl(input.url);
    // Saved again after it was deleted, so the fresh copy takes its place.
    if (url) this.#eraseSources("spaceId = ? AND url = ?", spaceId, url);
    // Unless a deleted space still holds on to the old copy, then that one comes back.
    const held = this.#db
      .query("SELECT id FROM sources WHERE spaceId = ? AND url = ? AND deletedAt IS NOT NULL")
      .get(spaceId, url) as { id: string } | null;
    if (held && !existing) {
      this.restore(spaceId, held.id);
      return this.source(spaceId, held.id)!;
    }
    this.#pickFind(spaceId, url);
    if (input.text !== null)
      this.files.write(
        sourceKey(spaceId, id, "md"),
        [`# ${input.title}`, url, input.text].filter(Boolean).join("\n\n") + "\n",
      );
    if (input.image) this.files.write(sourceKey(spaceId, id, "image"), input.image.bytes);
    if (input.original) this.files.write(sourceKey(spaceId, id, "original"), input.original.bytes);
    const pictures = (input.pictures ?? []).map(({ bytes, ...about }, i) => {
      this.files.write(sourceKey(spaceId, id, `picture-${i + 1}`), bytes);
      return about;
    });
    this.#db
      .query(
        `INSERT INTO sources (id, spaceId, url, title, kind, reason, labels, folder, hasCopy, imageType, attachmentId,
           cardId, card, savedAt, body, pictures, original, pages, fileHash, waiting)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        spaceId,
        url,
        input.title,
        input.kind,
        input.reason,
        JSON.stringify(this.#labelNames(spaceId, input.labels)),
        this.#folderName(spaceId, input.folder),
        Number(input.text !== null),
        input.image?.type ?? null,
        input.attachmentId ?? null,
        input.cardId ?? null,
        input.card ? JSON.stringify(input.card) : null,
        new Date().toISOString(),
        input.text ?? "",
        JSON.stringify(pictures),
        input.original?.name ?? null,
        input.pages ?? null,
        input.fileHash ?? null,
        input.later ? 1 : null,
      );
    return this.source(spaceId, id)!;
  }

  /** Videos that were saved as a link only, before the PC was set up, get a try too. */
  waitForTranscripts() {
    this.#db.exec(
      "UPDATE sources SET waiting = 1 WHERE kind = 'video' AND NOT hasCopy AND waiting IS NULL",
    );
  }

  /** For when videos no longer go through a PC. */
  stopWaiting() {
    this.#db.exec("UPDATE sources SET waiting = NULL WHERE waiting = 1");
  }

  waitingVideos(): { id: string; videoId: string }[] {
    const rows = this.#db
      .query(
        `SELECT s.id, s.url FROM sources s WHERE s.waiting = 1 AND ${ALIVE} ORDER BY s.savedAt DESC`,
      )
      .all() as { id: string; url: string }[];
    return rows.flatMap(({ id, url }) => {
      const videoId = youtubeId(new URL(url));
      return videoId ? [{ id, videoId }] : [];
    });
  }

  /** Null when the video has no words to read. */
  endWait(id: string, text: string | null) {
    const waits = this.#db.query("SELECT 1 FROM sources WHERE id = ? AND waiting = 1").get(id);
    if (waits) this.setTranscript(id, text);
  }

  /** Takes the place of the one before, if there is one. */
  setTranscript(id: string, text: string | null) {
    const row = this.#db.query("SELECT spaceId, title, url FROM sources WHERE id = ?").get(id) as {
      spaceId: string;
      title: string;
      url: string;
    } | null;
    if (!row) return;
    if (text !== null)
      this.files.write(
        sourceKey(row.spaceId, id, "md"),
        `${[`# ${row.title}`, row.url, text].join("\n\n")}\n`,
      );
    this.#db
      .query("UPDATE sources SET waiting = 0, hasCopy = ?, body = ? WHERE id = ?")
      .run(Number(text !== null), text ?? "", id);
  }

  /** Null takes them out of their folder. */
  moveSources(spaceId: string, ids: string[], folder: string | null) {
    const name = this.#folderName(spaceId, folder);
    const own = this.#db.query("UPDATE sources SET folder = ? WHERE id = ? AND spaceId = ?");
    const shared = this.#db.query(
      "UPDATE shared SET folder = ? WHERE sourceId = ? AND spaceId = ?",
    );
    for (const id of ids) for (const move of [own, shared]) move.run(name, id, spaceId);
  }

  rename(id: string, title: string) {
    this.#db.query("UPDATE sources SET title = ? WHERE id = ?").run(title, id);
  }

  /**
   * What the agent wants. The labels the user added stay, and the ones they removed stay away. True when that changed the
   * outcome.
   */
  setLabels(spaceId: string, ids: string[], labels: string[]): boolean {
    const known = this.#labelNames(spaceId, labels);
    const change = this.#db.query("UPDATE sources SET labels = ? WHERE id = ?");
    let changed = false;
    for (const id of ids) {
      const { added, removed } = this.#labelEdits(id);
      const kept = known.filter((l) => !removed.some((r) => sameLabel(r, l)));
      const all = this.#labelNames(spaceId, [...added, ...kept]);
      change.run(JSON.stringify(all), id);
      changed ||= kept.length < known.length || all.length > kept.length;
    }
    return changed;
  }

  /** The agent does what the user asked for, so every difference counts as the user's own. */
  setLabelsForUser(spaceId: string, ids: string[], labels: string[]) {
    const wanted = this.#labelNames(spaceId, labels);
    for (const id of ids) {
      const { labels: before } = this.source(spaceId, id)!;
      const missing = (from: string[], other: string[]) =>
        from.filter((l) => !other.some((o) => sameLabel(o, l)));
      for (const l of missing(before, wanted)) this.editLabel(spaceId, [id], l, false);
      for (const l of missing(wanted, before)) this.editLabel(spaceId, [id], l, true);
    }
  }

  /** The user puts one label on sources of this library, or takes it off. Returns how many it found. */
  editLabel(spaceId: string, ids: string[], wanted: string, on: boolean): number {
    const [label] = this.#labelNames(spaceId, [wanted]);
    const sources = ids.flatMap((id) => this.source(spaceId, id) ?? []).filter((s) => s.here);
    if (!label) return 0;
    this.#db.transaction(() => {
      for (const source of sources) this.#editOne(source, label, on);
    })();
    return sources.length;
  }

  #editOne(source: Source, label: string, on: boolean) {
    const without = (labels: string[]) => labels.filter((l) => !sameLabel(l, label));
    const edits = this.#labelEdits(source.id);
    const added = without(edits.added);
    const removed = without(edits.removed);
    (on ? added : removed).push(label);
    this.#db
      .query("UPDATE sources SET labels = ?, labelEdits = ? WHERE id = ?")
      .run(
        JSON.stringify([...without(source.labels), ...(on ? [label] : [])]),
        JSON.stringify({ added, removed }),
        source.id,
      );
  }

  #labelEdits(id: string): { added: string[]; removed: string[] } {
    const row = this.#db.query("SELECT labelEdits FROM sources WHERE id = ?").get(id) as {
      labelEdits: string;
    };
    return JSON.parse(row.labelEdits);
  }

  /** "beginner" becomes an existing "Beginner", so letter case never makes a second label. */
  #labelNames(spaceId: string, wanted: string[]): string[] {
    const known = new Map(
      this.sources(spaceId).flatMap((s) => s.labels.map((l) => [l.toLowerCase(), l] as const)),
    );
    return [
      ...new Map(
        wanted.map((l) => l.trim()).map((l) => [l.toLowerCase(), known.get(l.toLowerCase()) ?? l]),
      ).values(),
    ].filter(Boolean);
  }

  /** "hands" goes into an existing "Hands", so letter case never makes a second folder. */
  #folderName(spaceId: string, wanted: string | null): string | null {
    const name = wanted && tidyFolder(wanted);
    if (!name) return null;
    const folders = this.#db
      .query("SELECT DISTINCT folder FROM shelves WHERE spaceId = ? AND folder IS NOT NULL")
      .all(spaceId) as { folder: string }[];
    const known = new Map(
      folders.flatMap(({ folder }) =>
        [topFolder(folder), folder].map((f) => [f.toLowerCase(), f] as const),
      ),
    );
    const top = topFolder(name);
    return (
      // A folder from before folders could hold folders can have a slash in its own name.
      known.get(wanted.trim().toLowerCase()) ??
      known.get(name.toLowerCase()) ??
      (known.get(top.toLowerCase()) ?? top) + name.slice(top.length)
    );
  }

  /** Changes a note or a kept card everywhere it is shown. Only its folder belongs to this space alone. */
  update(
    spaceId: string,
    { id, spaceId: home, kind }: Source,
    input: About & { title: string; text: string; cardId?: string; card?: KeptCard },
  ): Source {
    this.files.write(sourceKey(home, id, "md"), `# ${input.title}\n\n${input.text}\n`);
    this.#db
      .query(
        "UPDATE sources SET title = ?, reason = ?, body = ?, cardId = ?, card = ?, kind = ? WHERE id = ?",
      )
      .run(
        input.title,
        input.reason,
        input.text,
        input.cardId ?? null,
        input.card ? JSON.stringify(input.card) : null,
        input.card?.kind ?? kind,
        id,
      );
    this.setLabels(spaceId, [id], input.labels);
    this.moveSources(spaceId, [id], input.folder);
    return this.source(spaceId, id)!;
  }

  /** Keeps a card from the conversation, or puts it in place of an older one. Null when there is no such card. */
  keepCard(spaceId: string, cardId: string, about: About, older?: Source): Source | null {
    const card = this.#card(spaceId, cardId);
    if (
      !card ||
      card.kind === "questions" ||
      card.kind === "roadmap" ||
      card.kind === "review" ||
      card.kind === "exercises" ||
      card.kind === "claims" ||
      card.kind === "table"
    )
      return null;
    const kept = this.#find(spaceId, "shelves.sourceId IS NOT NULL AND s.cardId = $value", cardId);
    if (kept[0]) return kept[0];
    const input = { ...about, title: card.title, text: asText(card), cardId, card };
    return older
      ? this.update(spaceId, older, input)
      : this.saveSource(spaceId, { ...input, url: null, kind: card.kind, image: null });
  }

  /** A card's id is its answer's id and its place in that answer. */
  #card(spaceId: string, cardId: string): Card | null {
    const [turnId = "", at] = cardId.split(":");
    const row = this.#db
      .query("SELECT cards FROM turns WHERE id = ? AND spaceId = ?")
      .get(turnId, spaceId) as { cards: string } | null;
    return row ? ((JSON.parse(row.cards) as Card[])[Number(at)] ?? null) : null;
  }

  /** Written at once, so a card can be kept while its answer is still being written. Returns the card's id. */
  addCard(turn: Turn, card: Card): string {
    turn.cards.push(card);
    this.#saveCards(turn);
    return `${turn.id}:${turn.cards.length - 1}`;
  }

  /** Puts the claims under the answer, or updates them there. */
  showClaims(turn: Turn, claims: Claim[]) {
    const old = turn.cards.find((c) => c.kind === "claims");
    if (!old) return void this.addCard(turn, { kind: "claims", title: "Checked claims", claims });
    old.claims = claims;
    this.#saveCards(turn);
  }

  /** One card for each table, with everything that was done to it. */
  showTable(turn: Turn, card: TableCard) {
    const old = turn.cards.find((c) => c.kind === "table" && c.tableId === card.tableId) as
      CardOf<"table"> | undefined;
    if (!old) return void this.addCard(turn, { kind: "table", ...card });
    Object.assign(old, {
      title: card.title,
      done: [...old.done, ...card.done],
      changes: [...old.changes, ...card.changes],
      chart: card.chart ?? old.chart,
    });
    this.#saveCards(turn);
  }

  #saveCards({ id, cards }: Turn) {
    this.#db.query("UPDATE turns SET cards = ? WHERE id = ?").run(JSON.stringify(cards), id);
  }

  /** What a note says that was held against its page. */
  claims({ id }: Pick<Source, "id">): Claim[] {
    const row = this.#db.query("SELECT claims FROM sources WHERE id = ?").get(id);
    return JSON.parse((row as { claims: string }).claims);
  }

  setClaims({ id }: Pick<Source, "id">, claims: Claim[]) {
    this.#db.query("UPDATE sources SET claims = ? WHERE id = ?").run(JSON.stringify(claims), id);
  }

  /** Null when there are no exercises with this id. */
  exercises(spaceId: string, cardId: string): CardOf<"exercises"> | null {
    const card = this.#card(spaceId, cardId);
    return card?.kind === "exercises" ? card : null;
  }

  /** Writes what came of one exercise, and when it comes back. Only a finished answer can change. */
  setOutcome(spaceId: string, cardId: string, at: number, outcome: Outcome): Turn {
    const [turnId = "", place] = cardId.split(":");
    return this.#db.transaction(() => {
      const card = this.exercises(spaceId, cardId)!;
      const item = card.items[at]!;
      const { verdict, reply, why } = outcome;
      const back = verdict && this.#practice(spaceId, item, { verdict, reply, why: why.join(" ") });
      const kept = {
        ...outcome,
        back: back ? { on: back.due, understood: isUnderstood(back) } : null,
      };
      this.#db
        .query("UPDATE turns SET cards = json_set(cards, ?, json(?)) WHERE id = ?")
        .run(`$[${Number(place)}].outcomes[${at}]`, JSON.stringify(kept), turnId);
      return this.turns(spaceId).find((t) => t.id === turnId)!;
    })();
  }

  #practice(
    spaceId: string,
    item: Item,
    { verdict, reply, why }: { verdict: Verdict | "skipped"; reply: Reply; why: string },
  ): Practice {
    const before = this.practice(spaceId).find(
      (p) => p.skill.toLowerCase() === item.skill.toLowerCase(),
    );
    const last = { task: item.task, said: saidText(item, reply).slice(0, 400), verdict, why };
    const next = practiced(before ?? null, before?.skill ?? item.skill, last, this.today());
    this.#db
      .query(
        "INSERT INTO practice (spaceId, skill, state) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET state = excluded.state",
      )
      .run(spaceId, next.skill, JSON.stringify(next));
    return next;
  }

  /** What was practiced here, the first due first. */
  practice(spaceId: string): Practice[] {
    const rows = this.#db
      .query("SELECT state FROM practice WHERE spaceId = ? ORDER BY state ->> 'due', rowid")
      .all(spaceId) as { state: string }[];
    return rows.map((row) => JSON.parse(row.state));
  }

  /** Returns false when it was not practiced here. */
  stopPractice(spaceId: string, skill: string): boolean {
    return (
      this.#db.query("DELETE FROM practice WHERE spaceId = ? AND skill = ?").run(spaceId, skill)
        .changes > 0
    );
  }

  /** A saved moment on the user's own clock, such as "Jan 1, 2027, 21:04". */
  localTime(iso: string): string {
    if (isDayOnly(iso)) return iso;
    return new Date(iso).toLocaleString("en-US", {
      timeZone: this.zone(),
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }

  /** The day it was on the user's own clock. */
  dayOf(iso: string): string {
    if (isDayOnly(iso)) return iso;
    return Temporal.Instant.from(iso).toZonedDateTimeISO(this.zone()).toPlainDate().toString();
  }

  /** The same with the time, such as "2027-01-02 21:04". A day that was corrected has none. */
  momentOf(iso: string): string {
    if (isDayOnly(iso)) return iso;
    return Temporal.Instant.from(iso)
      .toZonedDateTimeISO(this.zone())
      .toPlainDateTime()
      .toString({ smallestUnit: "minute" })
      .replace("T", " ");
  }

  /** A time on the user's own clock, as a moment. */
  momentAt(day: string, time: string): string {
    return Temporal.PlainDateTime.from(`${day}T${time}`)
      .toZonedDateTime(this.zone())
      .toInstant()
      .toString();
  }

  /** The date on the user's own clock. */
  today(): string {
    return Temporal.Now.plainDateISO(this.zone()).toString();
  }

  keptCard(source: Source): KeptCard | null {
    const { card } = this.#db.query("SELECT card FROM sources WHERE id = ?").get(source.id) as {
      card: string | null;
    };
    return card === null ? null : JSON.parse(card);
  }

  text(source: Source): string | null {
    const body = (id: string) =>
      (this.#db.query("SELECT body FROM sources WHERE id = ?").get(id) as { body: string }).body;
    if (source.versions.length)
      return source.versions
        .map(({ id, at, note }, i) =>
          [`## Version ${i + 1}, ${this.momentOf(at)}`, note, body(id)]
            .filter(Boolean)
            .join("\n\n"),
        )
        .join("\n\n");
    return source.hasCopy ? body(source.id) : null;
  }

  /** Of the user's own work, the newest version stands for it. */
  async image(source: Source, id = source.versions.at(-1)?.id ?? source.id): Promise<Image | null> {
    if (source.cardId) return this.#cover(source);
    const { imageType } = this.#db.query("SELECT imageType FROM sources WHERE id = ?").get(id) as {
      imageType: string | null;
    };
    const bytes = imageType && (await this.files.read(sourceKey(source.spaceId, id, "image")));
    return bytes ? { bytes, type: imageType } : null;
  }

  /** A kept card has no picture of its own, so the first one it shows stands for it. */
  async #cover(source: Source): Promise<Image | null> {
    const card = this.keptCard(source);
    const shown: { drawing?: string; sourceId?: string; picture?: number }[] =
      card?.kind === "steps" ? card.steps : card?.kind === "map" ? card.parts : [];
    for (const { drawing, sourceId, picture } of shown) {
      if (drawing) return { bytes: new TextEncoder().encode(drawing), type: "image/svg+xml" };
      const from = sourceId && this.source(source.spaceId, sourceId);
      // Never a card inside a card, which could lead back to this one.
      const image =
        from && !from.cardId && (await (picture ? this.picture(from, picture) : this.image(from)));
      if (image) return image;
    }
    return null;
  }

  /** What goes with a source in this library: what the agent linked, and what saved cards were made from. */
  links(spaceId: string, source: Source): SourceLink[] {
    const made = this.#db
      .query("SELECT * FROM links WHERE spaceId = ? AND removed = 0 AND ? IN (fromId, toId)")
      .all(spaceId, source.id) as Link[];
    const linked = made.flatMap(({ fromId, toId, kind, onFrom, onTo }): SourceLink[] => {
      const isFrom = fromId === source.id;
      const other = this.source(spaceId, isFrom ? toId : fromId);
      const [from, to] = SIDES[kind];
      // A link between two pictures that became one work leads nowhere.
      return other?.here && other.id !== source.id
        ? [{ side: isFrom ? from : to, source: other, reason: isFrom ? onFrom : onTo }]
        : [];
    });
    const facts = [
      ...this.#madeFrom(spaceId, source),
      ...this.#find(
        spaceId,
        `shelves.sourceId IS NOT NULL AND s.id IN (SELECT c.id FROM sources c, json_tree(c.card) AS part
          WHERE c.card IS NOT NULL AND part.key = 'sourceId' AND part.value = $value)`,
        source.id,
      ).flatMap((card) =>
        this.#madeFrom(spaceId, card)
          .filter((f) => f.source.id === source.id)
          .map((f): SourceLink => ({ side: "usedIn", source: card, reason: f.reason })),
      ),
    ];
    // What the agent says about two sources tells more than that one uses the other.
    return [
      ...linked,
      ...facts.filter((f) => !linked.some((l) => l.source.id === f.source.id)),
    ].toSorted((a, b) => LINK_SIDES.indexOf(a.side) - LINK_SIDES.indexOf(b.side));
  }

  /** The sources a kept card shows, with the parts that show them. */
  #madeFrom(spaceId: string, source: Source): SourceLink[] {
    const card = this.keptCard(source);
    const parts =
      card?.kind === "steps"
        ? card.steps.map((s, i) => ({ id: s.sourceId, name: `step ${i + 1}, ${s.title}` }))
        : card?.kind === "map"
          ? card.parts.map((p) => ({ id: p.sourceId, name: p.name }))
          : [];
    return [...Map.groupBy(parts, (p) => p.id)].flatMap(([id, its]) => {
      const from = id && id !== source.id ? this.source(spaceId, id) : null;
      const names = its.map((p) => p.name).join("; ");
      return from?.here ? [{ side: "madeFrom", source: from, reason: `Shown in ${names}` }] : [];
    });
  }

  /** Two sources have one link at most, so a new one takes the place of the old. False when the user removed it. */
  link(spaceId: string, link: Link, evenIfRemoved: boolean): boolean {
    const { fromId, toId, kind, onFrom, onTo } = link;
    const pair = "spaceId = $space AND $a IN (fromId, toId) AND $b IN (fromId, toId)";
    const ids = { $space: spaceId, $a: fromId, $b: toId };
    return this.#db.transaction(() => {
      const old = this.#db.query(`SELECT removed FROM links WHERE ${pair}`).get(ids) as {
        removed: number;
      } | null;
      if (old?.removed && !evenIfRemoved) return false;
      this.#db.query(`DELETE FROM links WHERE ${pair}`).run(ids);
      this.#db
        .query(
          "INSERT INTO links (spaceId, fromId, toId, kind, onFrom, onTo) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(spaceId, fromId, toId, kind, onFrom, onTo);
      return true;
    })();
  }

  /** Takes a link away, or puts it back. Returns false when there is none. */
  removeLink(spaceId: string, a: string, b: string, removed: boolean): boolean {
    return (
      this.#db
        .query(
          "UPDATE links SET removed = ? WHERE spaceId = ? AND ? IN (fromId, toId) AND ? IN (fromId, toId)",
        )
        .run(Number(removed), spaceId, a, b).changes > 0
    );
  }

  /** The file a source was made from. */
  async original(source: Source): Promise<Original | null> {
    const kept = source.attachmentId && this.attachment(source.spaceId, source.attachmentId);
    const [name, key] = kept
      ? [kept.name, kept.key]
      : [source.original, sourceKey(source.spaceId, source.id, "original")];
    const bytes = name && (await this.files.read(key));
    return bytes ? { name, bytes } : null;
  }

  /** One of the pictures inside a page, or one page of a PDF. The first is 1. */
  async picture(source: Source, number: number): Promise<Image | null> {
    if (source.pages !== null) {
      const pdf = hasPicture(source, number) && (await this.original(source));
      return pdf ? drawPage(pdf.bytes, number) : null;
    }
    const version = source.versions[number - 1];
    if (version) return this.image(source, version.id);
    const about = source.pictures[number - 1];
    const key = sourceKey(source.spaceId, source.id, `picture-${number}`);
    const bytes = about && (await this.files.read(key));
    return bytes ? { bytes, type: about.type } : null;
  }

  /** Matches in this library first, then what only other spaces have. With no space, it looks through all of them. */
  search(spaceId: string | null, query: string, limit = 10): SearchHit[] {
    const rows = this.#db
      .query(`SELECT ${SOURCE}, s.body FROM ${SOURCES} WHERE ${ALIVE} AND s.versionOf IS NULL`)
      .all({ $space: spaceId ?? "" }) as (SourceRow & { body: string })[];
    const docs = rows.map(({ body, ...row }) => {
      const source = toSource(row as SourceRow);
      const text = source.versions.length ? this.text(source)! : body;
      return {
        source,
        text,
        heading: normalize(
          [source.title, source.reason, ...source.labels, source.folder ?? ""].join(" "),
        ),
        body: normalize(text),
      };
    });
    const [here = [], others = []] = [true, false].map((mine) =>
      rank(
        docs.filter((d) => d.source.here === mine),
        query,
      ).slice(0, limit),
    );
    const known = new Set(here.map((d) => d.source.url));
    return [
      ...here,
      ...others.filter(({ source }) => source.url === null || !known.has(source.url)),
    ].map(({ source, text }) => ({ source, excerpt: excerpt(text, query) }));
  }

  turns(spaceId: string): Turn[] {
    const rows = this.#db
      .query(
        `SELECT ${TURN} FROM turns WHERE spaceId = ? AND status NOT IN ('waiting', 'canceled') ORDER BY rowid`,
      )
      .all(spaceId) as TurnRow[];
    return rows.map((stored) => {
      const { steps, cards, sourceIds, usage, planLimit, workers, about, repeat, ...row } = stored;
      return {
        ...row,
        repeat: repeat === null ? null : (JSON.parse(repeat) as Turn["repeat"]),
        planLimit: planLimit === null ? null : (JSON.parse(planLimit) as Turn["planLimit"]),
        workers: JSON.parse(workers) as Turn["workers"],
        about: JSON.parse(about) as Subject[],
        attachments: this.#attachments(row.id),
        steps: JSON.parse(steps) as Step[],
        cards: JSON.parse(cards) as Card[],
        usage: usage === null ? null : (JSON.parse(usage) as AnswerUsage),
        sources: (JSON.parse(sourceIds) as string[]).flatMap(
          (id) => this.source(spaceId, id) ?? [],
        ),
      };
    });
  }

  #attachments(turnId: string): Attachment[] {
    const rows = this.#db
      .query(
        "SELECT id, name, size, width, height, mime FROM attachments WHERE turnId = ? ORDER BY rowid",
      )
      .all(turnId) as AttachmentRow[];
    return rows.map(({ width, height, ...row }) => ({
      ...row,
      image: width && height ? { width, height } : null,
    }));
  }

  attachment(
    spaceId: string,
    id: string,
  ): { name: string; isImage: boolean; mime: string | null; key: string } | null {
    const row = this.#db
      .query("SELECT name, width, mime FROM attachments WHERE id = ? AND spaceId = ?")
      .get(id, spaceId) as {
      name: string;
      width: number | null;
      mime: string | null;
    } | null;
    return (
      row && {
        name: row.name,
        isImage: row.width !== null,
        mime: row.mime,
        key: attachmentKey(spaceId, id),
      }
    );
  }

  #saveAttachment(turnId: string, spaceId: string, upload: Upload) {
    const id = randomUUID();
    this.files.write(attachmentKey(spaceId, id), upload.bytes);
    const [width, height] = upload.kind === "image" ? [upload.width, upload.height] : [null, null];
    this.#db
      .query(
        "INSERT INTO attachments (id, turnId, spaceId, name, size, width, height, mime) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        id,
        turnId,
        spaceId,
        upload.name,
        upload.bytes.length,
        width,
        height,
        upload.kind === "recording" ? upload.mime : null,
      );
  }

  /** What waits in this space, first in line first. */
  queue(spaceId: string): Queue {
    const rows = this.#db
      .query(
        "SELECT id, question, about, skill, choice FROM turns WHERE spaceId = ? AND status = 'waiting' ORDER BY rowid",
      )
      .all(spaceId) as (Pick<Waiting, "id" | "question" | "skill"> & {
      about: string;
      choice: string;
    })[];
    const { paused } = this.#db
      .query("SELECT queuePause AS paused FROM spaces WHERE id = ?")
      .get(spaceId) as { paused: Pause | null };
    return {
      waiting: rows.map((row) => ({
        ...row,
        about: JSON.parse(row.about) as Subject[],
        choice: JSON.parse(row.choice) as Choice,
        attachments: this.#attachments(row.id),
      })),
      paused,
    };
  }

  pauseQueue(spaceId: string, why: Pause | null) {
    this.#db.query("UPDATE spaces SET queuePause = ? WHERE id = ?").run(why, spaceId);
  }

  /** Where the user's clock is. */
  zone(): string {
    return (this.#db.query("SELECT zone FROM library").get() as { zone: string }).zone;
  }

  setZone(zone: string) {
    this.#db.query("UPDATE library SET zone = ?").run(zone);
  }

  jobs(spaceId: string): Vacancy[] {
    const rows = this.#db
      .query(
        "SELECT id, data, checked, status, note, foundAt, closedAt FROM vacancies WHERE spaceId = ? ORDER BY foundAt DESC, rowid DESC",
      )
      .all(spaceId) as (Omit<Vacancy, keyof JobInput | "checked"> & {
      data: string;
      checked: number;
    })[];
    return rows.map(({ data, checked, ...row }) => {
      // Those saved by an earlier version do not have everything.
      const job = JSON.parse(data) as JobInput;
      return {
        ...job,
        experience: job.experience ?? null,
        gaps: job.gaps.map((g) => ({ ...g, asks: g.asks ?? "", has: g.has ?? null })),
        ...row,
        checked: !!checked,
      };
    });
  }

  /** The same ad, or the same job at the same company found on another site. */
  findJob(spaceId: string, { url, title, company, place }: JobInput): Vacancy | null {
    const same = (a: string | null, b: string | null) => a?.toLowerCase() === b?.toLowerCase();
    const jobs = this.jobs(spaceId);
    return (
      jobs.find((j) => jobKey(j.url) === jobKey(url)) ??
      jobs.find((j) => same(j.title, title) && same(j.company, company) && same(j.place, place)) ??
      null
    );
  }

  /** What the user decided about a known one stays. One that was closed is open again when it was found again. */
  saveJob(spaceId: string, input: JobInput, checked: boolean): { id: string; isNew: boolean } {
    const known = this.findJob(spaceId, input);
    if (known) {
      // The first address stays, because the user may have used it.
      const data = JSON.stringify({ ...input, url: known.url });
      this.#db
        .query("UPDATE vacancies SET data = ?, checked = ?, closedAt = NULL WHERE id = ?")
        .run(data, Number(checked), known.id);
      return { id: known.id, isNew: false };
    }
    const id = randomUUID();
    this.#db
      .query(
        "INSERT INTO vacancies (id, spaceId, key, data, checked, foundAt) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        id,
        spaceId,
        jobKey(input.url),
        JSON.stringify(input),
        Number(checked),
        new Date().toISOString(),
      );
    return { id, isNew: true };
  }

  markJobs(
    spaceId: string,
    ids: string[],
    { status, note, closed }: { status?: JobStatus; note?: string | null; closed?: boolean },
  ): number {
    let changed = 0;
    for (const id of ids) {
      const job = this.jobs(spaceId).find((j) => j.id === id);
      if (!job) continue;
      const now = status ?? job.status;
      changed += this.#db
        .query("UPDATE vacancies SET status = ?, note = ?, closedAt = ? WHERE id = ?")
        .run(
          now,
          // The reason belongs to "Not for me" only.
          now === "no" ? (note === undefined ? job.note : note) : null,
          closed === undefined ? job.closedAt : closed ? new Date().toISOString() : null,
          id,
        ).changes;
    }
    return changed;
  }

  schedules(spaceId: string): Schedule[] {
    return this.#schedules("spaceId = ?", spaceId).map((s) => s.schedule);
  }

  schedule(spaceId: string, id: string) {
    return this.#schedules("spaceId = ? AND id = ?", spaceId, id)[0] ?? null;
  }

  /** Those whose time has come, or that the user started while they could not run yet, in spaces that are not deleted. */
  dueSchedules(now: Date) {
    return this.#schedules(
      `COALESCE(startAt, nextAt) <= ? AND spaceId NOT IN ${DELETED_SPACES}`,
      now.toISOString(),
    );
  }

  #schedules(where: string, ...values: string[]): { schedule: Schedule; main: Choice }[] {
    const rows = this.#db
      .query(
        `SELECT id, spaceId, title, brief, skill, rule, background, zone, paused, nextAt, waits, lastAt, main
         FROM schedules WHERE ${where} ORDER BY rowid`,
      )
      .all(...values) as (Omit<Schedule, "when" | "paused" | "background"> & {
      rule: string;
      background: number;
      paused: number;
      main: string;
    })[];
    return rows.map(({ rule, background, paused, main, ...row }) => ({
      schedule: {
        ...row,
        when: JSON.parse(rule) as When,
        background: !!background,
        paused: !!paused,
      },
      main: JSON.parse(main) as Choice,
    }));
  }

  saveSchedule(
    spaceId: string,
    s: Omit<Schedule, "id" | "spaceId" | "waits" | "lastAt"> & { id?: string },
    main: Choice,
  ): string {
    const id = s.id ?? randomUUID();
    this.#db
      .query(
        `INSERT INTO schedules (id, spaceId, title, brief, skill, rule, background, zone, paused, main, nextAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, brief = excluded.brief, skill = excluded.skill,
           rule = excluded.rule, background = excluded.background, zone = excluded.zone, paused = excluded.paused,
           main = excluded.main, nextAt = excluded.nextAt, startAt = NULL, waits = NULL`,
      )
      .run(
        id,
        spaceId,
        s.title,
        s.brief,
        s.skill,
        JSON.stringify(s.when),
        Number(s.background),
        s.zone,
        Number(s.paused),
        JSON.stringify(main),
        s.nextAt,
      );
    return id;
  }

  ranSchedule(id: string, at: Date, nextAt: string | null) {
    this.#db
      .query(
        "UPDATE schedules SET lastAt = ?, nextAt = ?, startAt = NULL, waits = NULL WHERE id = ?",
      )
      .run(at.toISOString(), nextAt, id);
  }

  /** It was due, but this time is left out. */
  skipSchedule(id: string, nextAt: string | null, why: string) {
    this.#db
      .query("UPDATE schedules SET nextAt = ?, startAt = NULL, waits = ? WHERE id = ?")
      .run(nextAt, why, id);
  }

  /** It is due, but starts later. */
  holdSchedule(id: string, until: Date, why: string) {
    this.#db
      .query("UPDATE schedules SET startAt = ?, waits = ? WHERE id = ?")
      .run(until.toISOString(), why, id);
  }

  removeSchedule(spaceId: string, id: string): boolean {
    return (
      this.#db.query("DELETE FROM schedules WHERE id = ? AND spaceId = ?").run(id, spaceId)
        .changes > 0
    );
  }

  workerSettings(): WorkerSettings {
    const { workers } = this.#db.query("SELECT workers FROM library").get() as { workers: string };
    return JSON.parse(workers);
  }

  setWorkerSettings(settings: WorkerSettings) {
    this.#db.query("UPDATE library SET workers = ?").run(JSON.stringify(settings));
  }

  /** Newest first. */
  workers(spaceId: string): Worker[] {
    const rows = this.#db
      .query(`SELECT ${WORKER} FROM workers WHERE spaceId = ? ORDER BY rowid DESC LIMIT ?`)
      .all(spaceId, RECENT_WORKERS) as WorkerRow[];
    return rows.map(toWorker);
  }

  worker(spaceId: string, id: string): Worker | null {
    const row = this.#db
      .query(`SELECT ${WORKER} FROM workers WHERE spaceId = ? AND id = ?`)
      .get(spaceId, id) as WorkerRow | null;
    return row && toWorker(row);
  }

  addWorker(spaceId: string, job: Job, choice: Choice, main: Choice): Worker {
    const id = randomUUID();
    this.#db
      .query(
        "INSERT INTO workers (id, spaceId, title, brief, skill, schedule, team, choice, main, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting')",
      )
      .run(
        id,
        spaceId,
        job.title,
        job.brief,
        job.skill,
        job.schedule ?? null,
        job.team ?? null,
        JSON.stringify(choice),
        JSON.stringify(main),
      );
    return this.worker(spaceId, id)!;
  }

  /** The one that waits the longest, in any space that is not deleted. */
  nextWorker(): Worker | null {
    const row = this.#db
      .query(
        `SELECT ${WORKER} FROM workers WHERE status = 'waiting' AND spaceId NOT IN ${DELETED_SPACES}
         ORDER BY rowid LIMIT 1`,
      )
      .get() as WorkerRow | null;
    return row && toWorker(row);
  }

  workerJob(id: string): Job & { choice: Choice; main: Choice; report: string | null } {
    const { choice, main, ...job } = this.#db
      .query(
        "SELECT title, brief, skill, schedule, team, choice, main, report FROM workers WHERE id = ?",
      )
      .get(id) as Job & { choice: string; main: string; report: string | null };
    return { ...job, choice: JSON.parse(choice), main: JSON.parse(main) };
  }

  beginWorker(worker: Worker) {
    worker.status = "running";
    worker.startedAt = new Date().toISOString();
    this.#db
      .query("UPDATE workers SET status = 'running', startedAt = ? WHERE id = ?")
      .run(worker.startedAt, worker.id);
  }

  saveWorkerSteps({ id, steps }: Worker) {
    this.#db.query("UPDATE workers SET steps = ? WHERE id = ?").run(JSON.stringify(steps), id);
  }

  /** What it held against its pages. The answer that tells its result shows them. */
  setWorkerClaims(id: string, claims: Claim[]) {
    this.#db.query("UPDATE workers SET claims = ? WHERE id = ?").run(JSON.stringify(claims), id);
  }

  workerClaims(id: string): Claim[] {
    const row = this.#db.query("SELECT claims FROM workers WHERE id = ?").get(id);
    return JSON.parse((row as { claims: string }).claims);
  }

  finishWorker({ id, status, steps, error, usage, finishedAt }: Worker, report: string | null) {
    this.#db
      .query(
        "UPDATE workers SET status = ?, steps = ?, error = ?, usage = ?, finishedAt = ?, report = ? WHERE id = ?",
      )
      .run(
        status,
        JSON.stringify(steps),
        error,
        usage && JSON.stringify(usage),
        finishedAt,
        report,
        id,
      );
  }

  /** Returns false when it is still at work, or was finished. */
  restartWorker(spaceId: string, id: string): boolean {
    return (
      this.#db
        .query(
          `UPDATE workers SET status = 'waiting', steps = '[]', claims = '[]', error = NULL, usage = NULL, startedAt = NULL,
             finishedAt = NULL, dismissed = 0, tell = 'auto'
           WHERE id = ? AND spaceId = ? AND status IN ('failed', 'stopped')`,
        )
        .run(id, spaceId).changes > 0
    );
  }

  dismissWorker(spaceId: string, id: string) {
    this.#db
      .query("UPDATE workers SET dismissed = 1 WHERE id = ? AND spaceId = ?")
      .run(id, spaceId);
  }

  setTell(ids: string[], tell: Worker["tell"]) {
    const change = this.#db.query("UPDATE workers SET tell = ? WHERE id = ? AND status = 'done'");
    for (const id of ids) change.run(tell, id);
  }

  /** The turn that tells the user what these workers found. */
  addReport(spaceId: string, jobs: Worker[]): string {
    const choice = this.workerJob(jobs.at(-1)!.id).main;
    const id = this.addWaiting(spaceId, {
      question: "",
      attachments: [],
      about: [],
      skill: null,
      choice,
    });
    this.#db
      .query("UPDATE turns SET workers = ? WHERE id = ?")
      .run(JSON.stringify(jobs.map((j) => ({ id: j.id, title: j.title }))), id);
    return id;
  }

  /** The turn that answers what a schedule asks. */
  addRepeat({ id, spaceId, title, brief, skill }: Schedule, choice: Choice): string {
    const turnId = this.addWaiting(spaceId, {
      question: brief,
      attachments: [],
      about: [],
      skill,
      choice,
    });
    this.#db
      .query("UPDATE turns SET repeat = ? WHERE id = ?")
      .run(JSON.stringify({ id, title }), turnId);
    return turnId;
  }

  /** What the last worker of this schedule reported, apart from reports that start with `except`. */
  lastReport(schedule: string, except: string): string | null {
    const row = this.#db
      .query(
        "SELECT report FROM workers WHERE schedule = ? AND report NOT LIKE ? || '%' ORDER BY rowid DESC LIMIT 1",
      )
      .get(schedule, except) as { report: string } | null;
    return row?.report ?? null;
  }

  addWaiting(spaceId: string, asked: NewPrompt): string {
    const id = randomUUID();
    this.#db
      .query(
        "INSERT INTO turns (id, spaceId, question, about, status, skill, choice) VALUES (?, ?, ?, ?, 'waiting', ?, ?)",
      )
      .run(
        id,
        spaceId,
        asked.question,
        JSON.stringify(asked.about),
        asked.skill,
        JSON.stringify(asked.choice),
      );
    for (const upload of asked.attachments) this.#saveAttachment(id, spaceId, upload);
    return id;
  }

  /** Gives everything that would still go to an empty plan to another model: waiting prompts, and what workers find. */
  handOver(spaceId: string, choice: Choice, worker: Choice) {
    const to = JSON.stringify(choice);
    // The queue stopped because of the empty plan, so it goes on after the question that is asked again.
    if (this.queue(spaceId).paused === "failed") this.pauseQueue(spaceId, null);
    this.#db
      .query("UPDATE turns SET choice = ? WHERE spaceId = ? AND status = 'waiting'")
      .run(to, spaceId);
    this.#db
      .query("UPDATE workers SET main = ? WHERE spaceId = ? AND tell != 'told'")
      .run(to, spaceId);
    // One that failed runs on the other plan too when the user tries it again.
    this.#db
      .query("UPDATE workers SET choice = ? WHERE spaceId = ? AND status IN ('waiting', 'failed')")
      .run(JSON.stringify(worker), spaceId);
  }

  isWaiting(spaceId: string, id: string): boolean {
    return !!this.#db
      .query("SELECT 1 FROM turns WHERE id = ? AND spaceId = ? AND status = 'waiting'")
      .get(id, spaceId);
  }

  /** `keep` names the files that stay. */
  editWaiting(
    spaceId: string,
    id: string,
    question: string,
    about: Subject[],
    keep: string[],
    more: Upload[],
  ) {
    this.#db
      .query("UPDATE turns SET question = ?, about = ? WHERE id = ?")
      .run(question, JSON.stringify(about), id);
    this.#dropAttachments(id, spaceId, keep);
    for (const upload of more) this.#saveAttachment(id, spaceId, upload);
  }

  /** Returns false when it is too late, because the prompt already started. */
  cancelWaiting(spaceId: string, id: string, canceled: boolean): boolean {
    const [from, to] = canceled ? ["waiting", "canceled"] : ["canceled", "waiting"];
    return (
      this.#db
        .query("UPDATE turns SET status = ? WHERE id = ? AND spaceId = ? AND status = ?")
        .run(to, id, spaceId, from).changes > 0
    );
  }

  /** It moves behind every earlier turn, so the conversation reads in the order it happened. */
  startWaiting(spaceId: string, id: string): { turn: Turn; skill: string | null; choice: Choice } {
    const { question, attachments, about, skill, choice } = this.queue(spaceId).waiting.find(
      (w) => w.id === id,
    )!;
    const { workers, repeat } = this.#db
      .query("SELECT workers, repeat FROM turns WHERE id = ?")
      .get(id) as { workers: string; repeat: string | null };
    const startedAt = new Date().toISOString();
    this.#db
      .query(
        "UPDATE turns SET status = 'running', startedAt = ?, rowid = (SELECT MAX(rowid) + 1 FROM turns) WHERE id = ?",
      )
      .run(startedAt, id);
    const turn: Turn = {
      id,
      spaceId,
      question,
      attachments,
      about,
      status: "running",
      steps: [],
      answer: "",
      cards: [],
      sources: [],
      error: null,
      planLimit: null,
      usage: null,
      workers: JSON.parse(workers),
      repeat: repeat === null ? null : JSON.parse(repeat),
      startedAt,
      finishedAt: null,
    };
    return { turn, skill, choice };
  }

  /** The files of a turn, in the form the agent gets them. */
  uploads(turn: Turn): Promise<(Upload & { id: string })[]> {
    return Promise.all(
      turn.attachments.map(async ({ id, name, image }) => {
        const bytes = await this.files.read(attachmentKey(turn.spaceId, id));
        if (!bytes) throw new Error(`The file "${name}" is no longer there.`);
        // Pictures were already made ready when they came in.
        const upload: Upload = image
          ? { name, bytes, kind: "image", ...image }
          : await readUpload(new File([bytes as BlobPart], name));
        return { ...upload, id };
      }),
    );
  }

  #dropAttachments(turnId: string, spaceId: string, keep: string[] = []) {
    for (const { id } of this.#attachments(turnId)) {
      if (keep.includes(id)) continue;
      this.#db.query("DELETE FROM attachments WHERE id = ?").run(id);
      this.files.remove(attachmentKey(spaceId, id));
    }
  }

  finishTurn(turn: Turn & { status: Exclude<TurnStatus, "running"> }) {
    this.#db
      .query(
        "UPDATE turns SET status = ?, steps = ?, answer = ?, cards = ?, sourceIds = ?, error = ?, planLimit = ?, usage = ?, finishedAt = ? WHERE id = ?",
      )
      .run(
        turn.status,
        JSON.stringify(turn.steps),
        turn.answer,
        JSON.stringify(turn.cards),
        JSON.stringify(turn.sources.map((s) => s.id)),
        turn.error,
        turn.planLimit && JSON.stringify(turn.planLimit),
        turn.usage && JSON.stringify(turn.usage),
        turn.finishedAt,
        turn.id,
      );
  }

  /** The busiest model first. Answers that ended before Claude reported their tokens are left out. */
  modelTotals(since: Date): ModelTotal[] {
    const rows = this.#db
      .query(
        `SELECT usage FROM (SELECT usage, startedAt FROM turns UNION ALL SELECT usage, startedAt FROM workers)
         WHERE usage IS NOT NULL AND startedAt >= ?`,
      )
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
}
