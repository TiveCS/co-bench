import type { Attachment, Turn } from "../shared/types.ts";
import { isGemini } from "../shared/types.ts";

/** This many of the newest answers go along in a summary. Older ones get a line each. */
const IN_FULL = 12;
const LINES = 80;
const MAX_ANSWER = 4_000;
const MAX_OPENED = 24_000;

/** Claude keeps a conversation ready for one hour. After that it pays for every word of it again. */
const KEPT = 3_600_000;
/** A summary starts at about half of this, so a shorter conversation is better continued as it is. */
const WORTH_IT = 40_000;

/** How much Claude reads to continue a conversation, and when it last did. */
export type Read = { tokens: number; at: string };

export const isCostly = (read: Read | null, now = Date.now()) =>
  !!read && read.tokens >= WORTH_IT && now - Date.parse(read.at) >= KEPT;

export const nameFiles = (files: { id: string; name: string; mime?: string | null }[]) =>
  files
    .map((f) => `[attached ${f.mime?.split("/")[0] ?? ""} "${f.name}", id ${f.id}]`)
    .map((f) => f.replace("  ", " "))
    .join(" ");

const cut = (text: string, max: number, more: string) =>
  text.length > max ? `${text.slice(0, max)} [${more}]` : text;

const asked = (t: Turn) =>
  [
    ...(t.workers.length ? [`Worker reported on ${t.workers.map((w) => w.title).join(", ")}`] : []),
    ...(t.repeat ? [`Asked by the schedule "${t.repeat.title}":`] : []),
    // What the user thought of their work stays out, so a second try at judging it is not colored by it.
    ...t.about.filter((a) => a.kind !== "self").map((a) => `[about "${a.title}"]`),
    t.question,
    nameFiles(t.attachments),
  ]
    .filter(Boolean)
    .join(" ");

/** Turns a moment into the day on the user's own clock. */
type DayOf = (moment: string) => string;
const dayOfTurn = (t: Turn, dayOf: DayOf) => (t.startedAt ? `[${dayOf(t.startedAt)}] ` : "");

const exchange = (t: Turn, answer: string, dayOf: DayOf) =>
  `${dayOfTurn(t, dayOf)}${t.workers.length || t.repeat ? "" : "User: "}${asked(t)}\nYou: ${[answer, ...t.cards.map((c) => `[card: ${"title" in c ? c.title : c.questions.map((q) => q.text).join(" ")}]`)].join(" ")}`;

/** What Gemini answered since Claude last did. Claude's own conversation does not hold it. */
export function missed(history: Turn[]): Turn[] {
  const last = history.findLastIndex((t) => t.status !== "failed" && !isGemini(t.usage?.model));
  return history.slice(last + 1).filter((t) => isGemini(t.usage?.model));
}

export function whileAway(history: Turn[], dayOf: DayOf): string | null {
  const past = history.filter((t) => t.answer).slice(-IN_FULL);
  if (!past.length) return null;
  return `While you were away, another model answered in this space, as you:\n\n${past
    .map((t) => exchange(t, t.answer, dayOf))
    .join("\n\n")}\n\nThe user's new message follows.`;
}

/** The conversation so far, for a model that does not hold it. `history` has every turn of the space. */
export function summary(history: Turn[], dayOf: DayOf): string | null {
  const past = history
    .map((turn, i) => ({ turn, number: i + 1 }))
    .filter(({ turn }) => turn.answer);
  if (!past.length) return null;
  const older = past.slice(0, -IN_FULL);
  const lines = older
    .slice(-LINES)
    .map(
      ({ turn, number }) =>
        `${number}. ${dayOfTurn(turn, dayOf)}${cut(asked(turn).replaceAll(/\s+/g, " "), 120, "…")}`,
    );
  const full = past
    .slice(-IN_FULL)
    .map(
      ({ turn, number }) =>
        `(${number}) ${exchange(turn, cut(turn.answer, MAX_ANSWER, `the rest is in message ${number}`), dayOf)}`,
    );
  return [
    ...(lines.length ? [`What the user said longer ago, by number:\n${lines.join("\n")}`] : []),
    `Earlier in this space:\n\n${full.join("\n\n")}`,
    "This is shorter than what was really said, and leaves out cards, pictures and what you read. When the new message builds on something that is missing here, call read_conversation before you answer.\n\nThe user's new message follows.",
  ].join("\n\n");
}

/** Drawings are long, and only the page can show them. */
const cardText = (turn: Turn) =>
  turn.cards
    .map((c) =>
      JSON.stringify(c, (key, value) => (["drawing", "ink"].includes(key) ? undefined : value)),
    )
    .join("\n");

const everything = (t: Turn) => [`User: ${asked(t)}`, `You: ${t.answer}`, cardText(t)].join("\n");

/** Every message that has all the words, newest first. */
export function findInConversation(history: Turn[], words: string, dayOf: DayOf): string {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = history
    .map((turn, i) => ({ number: i + 1, day: dayOfTurn(turn, dayOf), text: everything(turn) }))
    .filter(({ text }) => wanted.every((w) => text.toLowerCase().includes(w)))
    .toReversed();
  if (!hits.length) return "No earlier message has all of these words. Try fewer, or other ones.";
  return hits
    .slice(0, 10)
    .map(({ number, day, text }) => {
      const at = text.toLowerCase().indexOf(wanted[0] ?? "");
      const from = Math.max(0, at - 150);
      return `Message ${number}: ${day}…${text.slice(from, from + 400).replaceAll(/\s+/g, " ")}…`;
    })
    .join("\n\n");
}

export function openMessage(
  history: Turn[],
  number: number,
  dayOf: DayOf,
): { text: string; pictures: Attachment[] } {
  const turn = history[number - 1];
  if (!turn) throw new Error(`There is no message ${number}. The last one is ${history.length}.`);
  return {
    text: cut(dayOfTurn(turn, dayOf) + everything(turn), MAX_OPENED, "the rest is left out"),
    pictures: turn.attachments.filter((a) => a.image),
  };
}
