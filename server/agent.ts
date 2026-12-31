import type { AnswerUsage, Choice, LoginStatus, Space, Step, Turn } from "../shared/types.ts";
import type { LibraryTools } from "./library-tools.ts";
import type { ProfileTools } from "./profile-tools.ts";
import type { Skills } from "./skills.ts";
import type { Upload } from "./uploads.ts";

export type Ask = {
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
