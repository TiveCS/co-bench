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
import type { JobTools } from "./job-tools.ts";
import type { LibraryTools } from "./library-tools.ts";
import type { ProfileTools } from "./profile-tools.ts";
import type { Image } from "./store.ts";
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
  tools: LibraryTools;
  profile: ProfileTools;
  jobs: JobTools;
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
};

export type Pointed = { title: string; text: string; image: Image | null };

/** What changes while a space is used, one text for each part. */
export type Told = Partial<
  Record<"today" | "user" | "roadmap" | "library" | "workers" | "jobs", string>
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
};

/** Whatever answers questions: Claude and Gemini, or the stand-in that tests use. */
export type Agent = {
  login: () => Promise<LoginStatus>;
  gemini: GeminiAccount;
  /** Resolves with the answer in Markdown. An AgentError carries a message the user can act on. */
  ask: (ask: Ask) => Promise<string>;
};

/** The picked model decides who answers. */
export const both = (
  claude: Omit<Agent, "gemini">,
  gemini: GeminiAccount & Pick<Agent, "ask">,
): Agent => ({
  login: claude.login,
  gemini,
  ask: (ask) => (isGemini(ask.choice.model) ? gemini.ask(ask) : claude.ask(ask)),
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
