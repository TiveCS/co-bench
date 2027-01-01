import { isGemini } from "../shared/types.ts";
import type {
  AnswerUsage,
  Choice,
  GeminiStatus,
  PlanLimit,
  LoginStatus,
  Space,
  Step,
  Turn,
} from "../shared/types.ts";
import type { Read } from "./conversation.ts";
import type { ClaimTools } from "./claims.ts";
import type { JobTools } from "./job-tools.ts";
import type { LibraryTools } from "./library-tools.ts";
import type { ProfileTools } from "./profile-tools.ts";
import type { Image } from "./store.ts";
import type { TableTools } from "./table-tools.ts";
import type { Skills } from "./skills.ts";
import type { Recording, Upload } from "./uploads.ts";
import type { WorkerDesk } from "./workers.ts";

export type Ask = {
  /** A worker does one job and reports to the main agent. It never talks to the user. */
  role: "main" | "worker";
  space: Space;
  question: string;
  /** The user may not be there, so nothing that cannot be undone. */
  alone: boolean;
  /** Each with the id it is kept under. */
  attachments: (Upload & { id: string })[];
  /** What the user points at, in words, with the picture when it is one. */
  about: Pointed[];
  /** The skill the user picked for this question. */
  skill: string | null;
  skills: Skills;
  choice: Choice;
  /** Finished turns, oldest first. Used when Claude no longer has the conversation. */
  history: Turn[];
  sessionId: string | null;
  /** What that conversation already holds about the space, so only changes are sent. */
  told: Told;
  /** How much that conversation holds, and when Claude last read it. */
  read: Read | null;
  tools: LibraryTools;
  profile: ProfileTools;
  jobs: JobTools;
  claims: ClaimTools;
  tables: TableTools;
  /** Lets Gemini hear or watch a file and answer one question about it. Null for a worker. */
  listen: GeminiAccount["listen"] | null;
  /** Hands work to workers. Null for a worker itself, and when the user turned them off. */
  desk: WorkerDesk | null;
  signal: AbortSignal;
  onStep: (step: Step) => void;
  /** The answer as written so far. It starts over when the agent goes back to work. */
  onText: (text: string) => void;
  /** Called again whenever more is known. The last call wins. */
  onUsage: (usage: AnswerUsage) => void;
  /** A new conversation has been told nothing yet. */
  onSession: (id: string | null) => void;
  onTold: (told: Told) => void;
  onRead: (read: Read) => void;
};

export type Pointed = { title: string; text: string; image: Image | null };

/** What changes while a space is used, one text for each part. */
export type Told = Partial<
  Record<
    "today" | "user" | "rules" | "roadmap" | "library" | "practice" | "workers" | "jobs" | "tables",
    string
  >
>;

/** The user's Google plan. */
export type GeminiAccount = {
  /** Whether Gemini can answer, and with which models. */
  status: () => Promise<GeminiStatus>;
  /** Null when Google does not say. */
  limits: () => Promise<PlanLimit[] | null>;
  /** Resolves with the link to open. */
  startSignIn: () => Promise<string>;
  finishSignIn: (code: string) => Promise<void>;
  signOut: () => Promise<void>;
  listen: (file: Recording, question: string, signal: AbortSignal) => Promise<string>;
};

/** Whatever answers questions: Claude and Gemini, or the stand-in that tests use. */
export type Agent = {
  login: () => Promise<LoginStatus>;
  gemini: GeminiAccount;
  /** Resolves with the answer in Markdown. An AgentError carries a message the user can act on. */
  ask: (ask: Ask) => Promise<string>;
  /** One short answer to one text, by rules, without tools or any knowledge of the conversation. */
  judge: (rules: string, text: string, choice: Choice, signal: AbortSignal) => Promise<string>;
};

/** The picked model decides who answers. */
export const both = (
  claude: Omit<Agent, "gemini">,
  gemini: GeminiAccount & Pick<Agent, "ask" | "judge">,
): Agent => ({
  login: claude.login,
  gemini,
  ask: (ask) => (isGemini(ask.choice.model) ? gemini.ask(ask) : claude.ask(ask)),
  judge: (rules, text, choice, signal) =>
    (isGemini(choice.model) ? gemini : claude).judge(rules, text, choice, signal),
});

export class AgentError extends Error {}

/** The plan is used up, so asking again only helps after the reset, or with another plan. */
export class LimitError extends AgentError {
  readonly resetsAt: string | null;
  constructor(message: string, resetsAt: string | null) {
    super(message);
    this.resetsAt = resetsAt;
  }
}
