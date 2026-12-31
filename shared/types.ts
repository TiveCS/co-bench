export type Space = { id: string; name: string };

export type Source = {
  id: string;
  spaceId: string;
  /** Null for a note, which the agent wrote itself. */
  url: string | null;
  title: string;
  kind: "page" | "video" | "note";
  /** Why the agent kept it, in one line. */
  reason: string;
  labels: string[];
  /** Where it sits in the library. A folder exists as long as something is in it. */
  folder: string | null;
  /** Whether the text (or transcript) was saved, not only the link. */
  hasCopy: boolean;
  hasImage: boolean;
  savedAt: string;
};

export type TurnStatus = "running" | "done" | "stopped" | "failed";
export type StepKind = "library" | "web" | "read" | "save" | "remember" | "organize";
export type Step = { kind: StepKind; detail: string };

/** `read` counts everything the model took in. `cached` is the part of it that was reused and costs far less. */
export type Tokens = { read: number; cached: number; written: number };

/** Tokens are null when an answer ended before Claude reported them. */
export type AnswerUsage = { model: string; effort: string | null; tokens: Tokens | null };

/** A file the user sent with a question. Pictures carry their size so the page can hold their place. */
export type Attachment = {
  id: string;
  name: string;
  size: number;
  image: { width: number; height: number } | null;
};

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

/** A model the signed-in account can use, with the effort levels it takes. */
export type ModelOption = { id: string; name: string; description: string; efforts: Effort[] };

/** Null leaves it to Claude's own default. */
export type Choice = { model: string | null; effort: Effort | null };

/** One question and everything the agent did to answer it. */
export type Turn = {
  id: string;
  spaceId: string;
  question: string;
  attachments: Attachment[];
  status: TurnStatus;
  steps: Step[];
  answer: string;
  /** Sources the answer shows as cards, in order. */
  sources: Source[];
  error: string | null;
  usage: AnswerUsage | null;
  startedAt: string | null;
  finishedAt: string | null;
};

export const MAX_FACT = 200;

/** One thing known about the user. A topic holds one fact, so newer news replaces the older. */
export type Fact = {
  topic: string;
  text: string;
  /** Known in every space, or only in the space it came from. */
  everywhere: boolean;
  updatedAt: string;
};

export type SpaceView = { space: Space; sources: Source[]; turns: Turn[]; facts: Fact[] };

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

export type LoginStatus =
  | { ok: true; standIn: boolean; account: Account; models: ModelOption[] }
  | { ok: false; reason: string };

/** What one model did for Co-Bench in the last seven days, across all spaces. */
export type ModelTotal = { model: string; effort: string | null; answers: number; tokens: Tokens };

export type SearchHit = { source: Source; excerpt: string };
