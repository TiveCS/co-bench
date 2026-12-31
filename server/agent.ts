import type { AnswerUsage, Choice, LoginStatus, Space, Step, Turn } from "../shared/types.ts";
import type { LibraryTools } from "./library-tools.ts";
import type { ProfileTools } from "./profile-tools.ts";
import type { Skills } from "./skills.ts";
import type { Upload } from "./uploads.ts";
import type { WorkerDesk } from "./workers.ts";

export type Ask = {
  /** A worker does one job and reports to the main agent. It never talks to the user. */
  role: "main" | "worker";
  space: Space;
  question: string;
  /** Each with the id it is kept under. */
  attachments: (Upload & { id: string })[];
  /** The skill the user picked for this question. */
  skill: string | null;
  skills: Skills;
  choice: Choice;
  /** Finished turns, oldest first. Used when Claude no longer has the conversation. */
  history: Turn[];
  sessionId: string | null;
  tools: LibraryTools;
  profile: ProfileTools;
  /** Hands work to workers. Null for a worker itself, and when the user turned them off. */
  desk: WorkerDesk | null;
  signal: AbortSignal;
  onStep: (step: Step) => void;
  /** The answer as written so far. It starts over when the agent goes back to work. */
  onText: (text: string) => void;
  /** Called again whenever more is known. The last call wins. */
  onUsage: (usage: AnswerUsage) => void;
  onSession: (id: string | null) => void;
};

/** Whatever answers questions: Claude, or the stand-in that tests use. */
export type Agent = {
  login: () => Promise<LoginStatus>;
  /** Resolves with the answer in Markdown. An AgentError carries a message the user can act on. */
  ask: (ask: Ask) => Promise<string>;
};

export class AgentError extends Error {}
