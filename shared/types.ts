export type Space = { id: string; name: string };

export type Source = {
  id: string;
  spaceId: string;
  url: string;
  title: string;
  kind: "page" | "video";
  /** Why the agent kept it, in one line. */
  reason: string;
  labels: string[];
  /** Whether the text (or transcript) was saved, not only the link. */
  hasCopy: boolean;
  hasImage: boolean;
  savedAt: string;
};

export type TurnStatus = "running" | "done" | "stopped" | "failed";
export type StepKind = "library" | "web" | "read" | "save";
export type Step = { kind: StepKind; detail: string };

/** One question and everything the agent did to answer it. */
export type Turn = {
  id: string;
  spaceId: string;
  question: string;
  status: TurnStatus;
  steps: Step[];
  answer: string;
  /** Sources the answer shows as cards, in order. */
  sources: Source[];
  error: string | null;
};

export type SpaceView = { space: Space; sources: Source[]; turns: Turn[] };

export type LoginStatus =
  | { ok: true; mode: "plan"; plan: string; warning: string | null }
  | { ok: true; mode: "stand-in" }
  | { ok: false; reason: string };

export type SearchHit = { source: Source; excerpt: string };
