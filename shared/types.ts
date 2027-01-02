import type { Practice } from "./exercises.ts";
import type { Card, SelfReview } from "./cards.ts";
import type { Vacancy } from "./jobs.ts";
import type { Schedule } from "./schedule.ts";
import type { Plan, Stuck } from "./plans.ts";
import type { Teaching } from "./teaching.ts";
import type { Table } from "./tables.ts";
import type { SpacePurpose } from "./space-purpose.ts";

export type Space = { id: string; name: string; purpose: SpacePurpose };

/** A source as one space sees it. It is stored once, and other spaces can put it in their library too. */
export type Source = {
  id: string;
  /** The space that saved it. */
  spaceId: string;
  /** That space's name, when it is not the space looking at it. */
  from: string | null;
  /** Whether it is in the library of the space looking at it. */
  here: boolean;
  /** Null for a note, which the agent wrote itself, and for the user's own files. */
  url: string | null;
  title: string;
  /** The last three are cards the agent made, kept so they open as they were. */
  kind: "page" | "video" | "note" | "image" | "file" | "pdf" | "steps" | "map" | "comparison";
  /** Why the agent kept it, in one line. */
  reason: string;
  labels: string[];
  /** Where it sits in the library. A folder exists as long as something is in it. See folders.ts for one inside another. */
  folder: string | null;
  /** Whether the text (or transcript) was saved, not only the link. */
  hasCopy: boolean;
  /** Whether its transcript still comes, through the user's PC. */
  waiting: boolean;
  /** For a kept card, whether anything in it has a picture. */
  hasImage: boolean;
  /** The pictures inside a saved page, in reading order. Its text points at them as picture:1, picture:2 and so on. */
  pictures: Picture[];
  /** The name of the file kept with it, when it came from the web or was added in the library. */
  original: string | null;
  /** How many pages a PDF has. Each can be shown as a picture. */
  pages: number | null;
  /** The attached file it was made from, when it is one of the user's own. */
  attachmentId: string | null;
  /** What a recording is, such as audio/mpeg. Null for everything else. */
  mime: string | null;
  /** The card in the conversation it was made from. */
  cardId: string | null;
  savedAt: string;
  /** The same work over time, such as a drawing from sketch to finish. The oldest comes first. Empty when there is only one. */
  versions: Version[];
};

export type Version = {
  /** The first one saved has the id of the source itself. */
  id: string;
  /** When the user sent it, or only the day when they corrected that. */
  at: string;
  /** What is different from the one before, or what the first one shows. */
  note: string;
};

/** The largest file the user can add to the library. A web server set up as in the README lets it through. */
export const MAX_ADDED = 48 * 1024 * 1024;

/** What happened to a file or link the user added. */
export type Added = {
  source: Source;
  /** It was in the library, or in another space's, before. */
  already: boolean;
  /** Why only the link was kept. */
  missing?: string;
};

export type TurnStatus = "running" | "done" | "stopped" | "failed";
export type StepKind =
  | "library"
  | "web"
  | "videos"
  | "open"
  | "read"
  | "save"
  | "remember"
  | "organize"
  | "delete"
  | "inbox"
  | "roadmap"
  | "purpose"
  | "teaching"
  | "skill"
  | "worker"
  | "jobs"
  | "schedule"
  | "rules"
  | "shorten"
  | "summary"
  | "listen"
  | "practice"
  | "check"
  | "table";
export type Step = { kind: StepKind; detail: string };

/** `read` counts everything the model took in. `cached` is the part of it that was reused because each step reads the conversation again. */
export type Tokens = { read: number; cached: number; written: number };

/** Tokens are null when an answer ended before Claude reported them. */
export type AnswerUsage = { model: string; effort: string | null; tokens: Tokens | null };

export type Picture = { caption: string; width: number; height: number; type: string };

/** A file the user sent with a question. Pictures carry their size so the page can hold their place. */
export type Attachment = {
  id: string;
  name: string;
  size: number;
  image: { width: number; height: number } | null;
  /** What a recording is, such as audio/mpeg or video/mp4. Null for everything else. */
  mime: string | null;
};

/** Something the user points at to ask about it, so no screenshot is needed. */
export type Subject = {
  kind: "source" | "picture" | "step" | "text" | "job" | "answers" | "self";
  /** What its tag says. */
  title: string;
  /** Null for a step or a passage that comes from the conversation. */
  sourceId: string | null;
  /** The number of the picture or PDF page inside the source. 0 is its cover. */
  picture: number | null;
  /** The step or the passage itself. For answers to exercises, the id of their card. */
  text: string;
  /** What the user thinks of their own work, for the kind "self". The agent does not get it before it has judged. */
  self?: SelfReview & { taskId: string };
};
export const MAX_SUBJECTS = 10;
/** The longest passage that goes along. */
export const MAX_PASSAGE = 4_000;

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

/** A model the signed-in account can use, with the effort levels it takes. */
export type ModelOption = { id: string; name: string; description: string; efforts: Effort[] };

/** Gemini is there when Antigravity is installed and signed in on the computer that runs Co-Bench. */
export type GeminiStatus =
  /** On Windows and a Mac the login is shared with Google's own program, so only that one can sign out. */
  | { state: "ok"; models: ModelOption[]; canSignOut: boolean }
  /** What to run on the computer that runs Co-Bench. */
  | { state: "missing"; reason: string; command: string }
  | { state: "signed-out" | "failed"; reason: string };

/** The model a prompt is sent with says who answers it. */
export const isGemini = (model: string | null | undefined) => !!model?.startsWith("gemini-");

/** Null leaves it to Claude's own default. */
export type Choice = { model: string | null; effort: Effort | null };

/** One question and everything the agent did to answer it. */
export type Turn = {
  id: string;
  spaceId: string;
  question: string;
  attachments: Attachment[];
  about: Subject[];
  status: TurnStatus;
  steps: Step[];
  answer: string;
  /** Steps, maps, comparisons and questions, shown under the answer. */
  cards: Card[];
  /** Sources the answer shows as cards, in order. */
  sources: Source[];
  error: string | null;
  /** Set when it failed because a plan was used up. */
  planLimit: { resetsAt: string | null } | null;
  usage: AnswerUsage | null;
  /** The finished workers this answer tells about. It then has no question from the user. */
  workers: Pick<Worker, "id" | "title">[];
  /** The schedule that asked this, and not the user. */
  repeat: Pick<Schedule, "id" | "title"> | null;
  startedAt: string | null;
  finishedAt: string | null;
};

/** What each model is suggested for when the agent picks one for a worker. */
export const MODEL_JOBS = {
  haiku: "a simple job, such as finding five videos or sorting a folder",
  sonnet: "normal research and writing",
  opus: "hard thinking, sources that disagree, or a mistake that would cost the user a lot, such as a roadmap",
};

export const MAX_WORKERS = 4;

/** Applies to every space. */
export type WorkerSettings = {
  /** How many run at once. With 0 the agent does everything in the conversation. */
  max: number;
  /** Null lets the agent suggest one for each job. */
  model: string | null;
  effort: Effort | null;
};

/** One job that runs beside the conversation. */
export type Worker = {
  id: string;
  spaceId: string;
  title: string;
  status: "waiting" | "running" | "done" | "stopped" | "failed";
  /** The schedule that started it. */
  schedule: string | null;
  /** What it shares with the workers that do the other parts. Their results are told together. */
  team: string | null;
  /** The model it was given. */
  model: string | null;
  steps: Step[];
  error: string | null;
  usage: AnswerUsage | null;
  /** Whether the agent told the user the result. "tap" waits until the user asks for it. */
  tell: "auto" | "tap" | "told";
  dismissed: boolean;
  startedAt: string | null;
  finishedAt: string | null;
};

/** A prompt that is sent once the answers before it are finished. It becomes the turn with the same id. */
export type Waiting = {
  id: string;
  question: string;
  attachments: Attachment[];
  about: Subject[];
  skill: string | null;
  choice: Choice;
};

/** Why the next prompt does not start by itself. */
export type Pause = "stopped" | "failed" | "asked" | "restarted";
export type Queue = { waiting: Waiting[]; paused: Pause | null };
export const MAX_WAITING = 20;

/** What the page hears while it is open. */
export type SpaceEvent =
  | { turn: Turn }
  | { queue: Queue }
  | { workers: Worker[] }
  | { jobs: Vacancy[]; schedules: Schedule[] }
  | Pick<SpaceView, "tables" | "deletedTables">
  | Pick<SpaceView, "plans" | "deletedPlans" | "stuck">
  /** Something in the library changed without an answer or a worker. */
  | { library: true }
  | { pc: PcStatus };

export const MAX_RULES = 4_000;
export const MAX_FACT = 200;

/** One thing known about the user. A topic holds one fact, so newer news replaces the older. */
export type Fact = {
  topic: string;
  text: string;
  /** Known in every space, or only in the space it came from. */
  everywhere: boolean;
  updatedAt: string;
};

/** A good page the agent found but did not save. Only the link is kept, until the user picks it. */
export type Find = { id: string; url: string; title: string; reason: string; foundAt: string };

export const KEEP_DELETED_DAYS = 30;
export const KEEP_FINDS_DAYS = 30;

/** How far Co-Bench is with the transcripts it fetches through the user's PC. */
/** What a video's transcript can be fetched in. "spoken" is whatever the person in it speaks. */
export const TRANSCRIPT_LANGUAGES = ["spoken", "en", "ja"] as const;
export type TranscriptLanguage = (typeof TRANSCRIPT_LANGUAGES)[number];

export type PcStatus = {
  /** "resting" when YouTube refused, and "failed" when a transcript broke off and is tried again. */
  state: "checking" | "away" | "fetching" | "resting" | "failed" | "idle";
  /** Videos without their transcript, in every space. */
  waiting: number;
  /** When the PC last answered, since Co-Bench started. */
  seenAt: string | null;
  /** When it goes on after a rest. */
  nextAt: string | null;
  /** What went wrong the last time. */
  problem: string | null;
};

export type SpaceView = {
  space: Space;
  sources: Source[];
  /** Deleted from this library in the last 30 days, newest first. */
  deleted: Source[];
  /** Extra finds that wait for the user, newest first. */
  inbox: Find[];
  /** The newest first. */
  plans: Plan[];
  deletedPlans: Pick<Plan, "id" | "goal">[];
  /** Set when it is time to ask whether the user is stuck. */
  stuck: Stuck | null;
  teaching: Teaching | null;
  /** How the user wants the agent to work here, in their own words. */
  rules: string;
  turns: Turn[];
  queue: Queue;
  /** Newest first. */
  workers: Worker[];
  workerSettings: WorkerSettings;
  /** Newest first. */
  jobs: Vacancy[];
  schedules: Schedule[];
  facts: Fact[];
  /** What comes back, the first due first. */
  practice: Practice[];
  /** The one that changed last comes first. */
  tables: Table[];
  /** Deleted in the last 30 days. */
  deletedTables: Pick<Table, "id" | "name">[];
  /** The user's own date. */
  today: string;
  /** Null when videos do not go through a PC. */
  pc: PcStatus | null;
};

/** What the page with all spaces shows of each. */
export type SpaceSummary = {
  space: Space;
  sources: number;
  /** The largest first. */
  folders: { name: string; sources: number }[];
  /** A few sources with a picture, newest first. */
  covers: Pick<Source, "id" | "spaceId" | "cardId" | "versions">[];
  inbox: number;
  plans: Plan[];
  usedAt: string | null;
  /** What ran by itself and was not seen yet. */
  unseen: string[];
  /** How many things are due for practice. */
  due: number;
  answering: boolean;
  /** How many workers are running. */
  workers: number;
};

/** Where the files are. `waiting` counts the ones still on this computer that belong in the bucket. */
export type StorageStatus = {
  folder: string;
  bucket: string | null;
  waiting: number;
  error: string | null;
};

export type PlanLimit = { label: string; usedPercent: number; resetsAt: string | null };

/** Whose Claude plan is in use and how much of it is left. Null means Claude did not report it. */
export type Account = {
  provider: "Claude";
  email: string | null;
  organization: string | null;
  plan: string;
  limits: PlanLimit[] | null;
  extraUsage: boolean | null;
};

/** Whether Co-Bench asks for a password, and whether this browser gave it. */
export type Session = { locked: boolean; signedIn: boolean };

export type LoginStatus =
  | { ok: true; standIn: boolean; account: Account; models: ModelOption[] }
  | { ok: false; reason: string };

/** What one model did for Co-Bench in the last seven days, across all spaces. */
export type ModelTotal = { model: string; effort: string | null; answers: number; tokens: Tokens };

export type SearchHit = { source: Source; excerpt: string };

export type Skill = {
  name: string;
  /** When to use it. Claude reads this to decide on its own. */
  description: string;
  from: "co-bench" | "you" | "market";
  url: string | null;
  enabled: boolean;
  /** It brings programs, which Co-Bench never runs. */
  scripts: boolean;
};
export type SkillText = { name: string; description: string; instructions: string };
export type SkillList = { skills: Skill[]; markets: string[] };

export type MarketSkill = {
  path: string;
  name: string;
  description: string;
  url: string;
  scripts: boolean;
};
/** What a GitHub repository offers. A plugin lives in another place, which opens the same way. */
export type Market = {
  place: string;
  skills: MarketSkill[];
  plugins: { name: string; description: string; place: string }[];
};
