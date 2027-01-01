import { z } from "zod";
import type { Ink, Written } from "./strokes.ts";

// Exercises the agent writes and the user answers on the page. Code judges what has one right answer. The agent
// judges the rest, in one message for the whole card.

const Line = (max: number) => z.string().trim().min(1).max(max);
const Right = z
  .array(Line(200))
  .max(12)
  .default([])
  .describe(
    "Every answer that is fully right, in each way it can be written, such as 飲んで and のんで. Those are judged at once. Anything else comes to you",
  );

export const AnswerInput = z.discriminatedUnion("by", [
  z
    .object({
      by: z.literal("write"),
      fields: z
        .array(Line(60))
        .min(1)
        .max(3)
        .default(["Your answer"])
        .describe('A label for each box, such as ["To a friend", "To your boss"]'),
      long: z.boolean().default(false).describe("True for a text of several sentences"),
      mustUse: z
        .array(z.object({ name: Line(40), forms: z.array(Line(30)).min(1).max(10) }))
        .max(5)
        .default([])
        .describe(
          "What the text has to use. The page ticks it off when it finds one of the forms, such as ので",
        ),
      right: Right.describe("Only for one short box. Leave it empty when the wording is free"),
      wrong: z
        .array(z.object({ answer: Line(200), why: Line(300) }))
        .max(8)
        .default([])
        .describe("Mistakes you expect, each with why it is wrong. Judged at once"),
    })
    .describe("They type. Use it for most things"),
  z
    .object({
      by: z.literal("fix"),
      parts: z.array(Line(80)).min(2).max(16).describe("The sentence or code, cut in parts"),
      wrong: z.number().int().min(1).describe("Which part is wrong. The first is 1"),
      right: Right,
    })
    .describe("They tap the part that is wrong, change it, and say why"),
  z
    .object({
      by: z.literal("pick"),
      options: z.array(Line(120)).min(2).max(5),
      right: Line(120).describe("One of the options, word for word"),
    })
    .describe("They pick one and say why. Only for a small difference, such as は or が"),
  z
    .object({
      by: z.literal("talk"),
      who: Line(40).describe("Who they talk to, such as: Shop clerk"),
      lines: z
        .array(Line(300))
        .min(1)
        .max(6)
        .describe("What the other one says, in turn. Each has to fit whatever the user answers"),
    })
    .describe("They answer line by line, and hear about mistakes only at the end"),
  z
    .object({
      by: z.literal("draw"),
      character: z
        .string()
        .max(2)
        .optional()
        .describe(
          "One kanji or kana to write from memory. Its strokes are judged at once. Leave it out for any other drawing, which comes to you as a picture",
        ),
    })
    .describe("They draw on a pad"),
]);

const Item = z.object({
  skill: Line(60).describe(
    "The one thing this tests, such as: て-form of む verbs. Same words each time, because this is how it comes back on a later day",
  ),
  task: Line(300).describe("What to do, in the user's language. Never gives the answer away"),
  text: z.string().max(1500).optional().describe("The word, sentence or code it is about"),
  hint: z.string().max(200).optional().describe("A reading or translation they may see"),
  drawing: z
    .string()
    .startsWith("<svg")
    .max(8000)
    .optional()
    .describe("A simple picture to answer about, as SVG like in show_steps"),
  sourceId: z.string().optional().describe("Shows the picture of this saved source"),
  picture: z.number().int().min(1).optional().describe("Which picture or page of that source"),
  answer: AnswerInput,
  solution: Line(500).describe(
    "One right answer and why. Shown after a wrong answer or I don't know",
  ),
});

export const ExercisesInput = {
  title: z.string().trim().min(1).max(60),
  items: z.array(Item).min(1).max(8),
};
export type Item = z.infer<typeof Item>;
/** What is written on it, for a card the agent makes by hand, such as in a test. */
export type ItemInput = z.input<typeof Item>;

/** In the order of getting better. */
export const VERDICTS = {
  "not yet": "Not yet",
  acceptable: "Acceptable",
  correct: "Correct",
} as const;
export type Verdict = keyof typeof VERDICTS;

export const MAX_POINTS = 8_000;
export const MAX_LINES = 400;
const Said = z.string().trim().max(6_000);
const Place = z.number().min(-20).max(130);
export const ReplyInput = z.discriminatedUnion("by", [
  z.object({ by: z.literal("write"), texts: z.array(Said).min(1).max(3) }),
  z.object({
    by: z.literal("fix"),
    part: z.number().int().min(1),
    text: Said,
    why: Said,
  }),
  z.object({ by: z.literal("pick"), option: Said, why: Said }),
  z.object({ by: z.literal("talk"), lines: z.array(Said).min(1).max(6) }),
  z.object({
    by: z.literal("draw"),
    ink: z
      .array(
        z
          .array(z.tuple([Place, Place, z.number().min(0).max(1).nullable(), z.number().min(0)]))
          .min(1),
      )
      .min(1)
      .max(MAX_LINES)
      .refine((ink) => ink.reduce((n, line) => n + line.length, 0) <= MAX_POINTS),
    /** Drawn with the brush, which is how the picture for the agent is drawn too. */
    brush: z.boolean(),
    /** They had the guide on, or watched how it is written, since the pad was empty. */
    helped: z.boolean(),
  }),
  z.object({ by: z.literal("skip") }),
]);
export type Reply = z.infer<typeof ReplyInput>;

export type Outcome = {
  reply: Reply;
  /** Null while the agent still has to judge it. */
  verdict: Verdict | "skipped" | null;
  why: string[];
  /** How it would be said or done better. */
  better: string | null;
  /** Where the user can check it. */
  source: string | null;
  /** When this comes back, and whether it was right on two different days. */
  back: { on: string; understood: boolean } | null;
};
export type Exercises = { title: string; items: Item[]; outcomes: (Outcome | null)[] };

/** The same words, whatever the spaces, the full stop, the width of the letters or a capital. */
const plain = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/[\s。．.!！?？、,"“”「」]/gu, "");
const isAmong = (said: string, list: string[]) => list.some((one) => plain(one) === plain(said));

/** Which of the things the text must use are in it. */
export const uses = (item: Item, text: string) =>
  item.answer.by === "write"
    ? item.answer.mustUse.map(({ name, forms }) => ({
        name,
        used: forms.some((form) => text.toLowerCase().includes(form.toLowerCase())),
      }))
    : [];

/** Answered, judged, and not fully right. */
export const isMissing = (o: Outcome | null | undefined) => !!o?.verdict && o.verdict !== "correct";

/** What code can say about an answer. The verdict is null when only the agent can judge it. */
export function judge(
  item: Item,
  reply: Reply,
  checkWriting: (character: string, ink: Ink[][]) => Written,
): Pick<Outcome, "verdict" | "why"> | null {
  const { answer, solution } = item;
  if (reply.by === "skip") return { verdict: "skipped", why: [solution] };
  if (reply.by !== answer.by) return null;
  const open = (...why: string[]) => ({ verdict: null, why });
  if (answer.by === "write" && reply.by === "write") {
    if (reply.texts.length !== answer.fields.length || reply.texts.some((t) => !t)) return null;
    const [said = ""] = reply.texts;
    const missing = uses(item, reply.texts.join("\n")).filter((u) => !u.used);
    if (missing.length) return open(`Not found in it: ${missing.map((u) => u.name).join(", ")}.`);
    if (answer.fields.length > 1 || answer.long) return open();
    if (isAmong(said, answer.right)) return { verdict: "correct", why: [solution] };
    const known = answer.wrong.find((w) => isAmong(said, [w.answer]));
    return known ? { verdict: "not yet", why: [known.why] } : open();
  }
  if (answer.by === "fix" && reply.by === "fix") {
    const before = answer.parts[reply.part - 1];
    if (before === undefined || !reply.text || before === reply.text) return null;
    if (reply.part !== answer.wrong)
      return {
        verdict: "not yet",
        why: [`“${before}” was right. The mistake is in another part.`],
      };
    if (!isAmong(reply.text, answer.right)) return open();
    return reply.why
      ? open("Fixed. The agent still reads your reason.")
      : {
          verdict: "acceptable",
          why: ["Fixed. You gave no reason, so it could also be a guess.", solution],
        };
  }
  if (answer.by === "pick" && reply.by === "pick") {
    if (!answer.options.includes(reply.option)) return null;
    if (reply.option !== answer.right) return { verdict: "not yet", why: [solution] };
    return reply.why
      ? open("Right. The agent still reads your reason.")
      : {
          verdict: "acceptable",
          why: ["Right. You gave no reason, so it could also be luck.", solution],
        };
  }
  if (answer.by === "talk" && reply.by === "talk")
    return reply.lines.length === answer.lines.length && reply.lines.every(Boolean) ? open() : null;
  if (answer.by === "draw" && reply.by === "draw") {
    if (!answer.character) return open();
    const written = checkWriting(answer.character, reply.ink);
    return written.verdict === "correct" && reply.helped
      ? {
          verdict: "acceptable",
          why: [...written.why, "You saw how it is written. Tomorrow you write it from memory."],
        }
      : written;
  }
  return null;
}

const MOST_STROKES = 40;
/** What the user did, in words, for the agent and for the list of what to practice. */
export function saidText({ answer }: Item, reply: Reply): string {
  switch (reply.by) {
    case "skip":
      return "I don't know";
    case "write":
      return answer.by === "write" && answer.fields.length > 1
        ? reply.texts.map((t, i) => `${answer.fields[i]}: ${t}`).join("\n")
        : reply.texts.join("\n");
    case "fix":
      return `${answer.by === "fix" ? `"${answer.parts[reply.part - 1]}" → ` : ""}"${reply.text}". Why: ${reply.why || "(nothing)"}`;
    case "pick":
      return `${reply.option}. Why: ${reply.why || "(nothing)"}`;
    case "talk":
      return reply.lines
        .map((line, i) =>
          answer.by === "talk" ? `${answer.who}: ${answer.lines[i]}\nUser: ${line}` : line,
        )
        .join("\n");
    case "draw": {
      if (answer.by === "draw" && answer.character) return `Wrote ${answer.character}`;
      const at = ([x, y]: Ink) => `(${Math.round(x)}, ${Math.round(y)})`;
      const strokes = reply.ink
        .slice(0, MOST_STROKES)
        .map((line, i) => `${i + 1}: ${at(line[0]!)} to ${at(line.at(-1)!)}`);
      return `A drawing of ${reply.ink.length} strokes. In the order they were drawn, in a square of 109 with 0, 0 at the top left: ${strokes.join("; ")}${reply.ink.length > MOST_STROKES ? "; and more" : ""}`;
    }
  }
}

export const waitsForAgent = (card: Exercises) =>
  card.outcomes.flatMap((o, i) => (o && o.verdict === null ? [i] : []));
export const pictureName = (at: number) => `exercise-${at + 1}.png`;

/** Everything the agent needs to judge what waits. */
export function toJudge(id: string, card: Exercises): string {
  const waiting = waitsForAgent(card);
  if (!waiting.length) return `The exercises "${card.title}" are all judged already.`;
  const done = card.outcomes.flatMap((o, i) =>
    o?.verdict ? [`${i + 1}, ${card.items[i]!.skill}: ${o.verdict}`] : [],
  );
  return [
    `The user's answers to the exercises "${card.title}", set id ${id}. Judge each of these with judge_answers.`,
    ...waiting.map((at) => {
      const item = card.items[at]!;
      const { reply, why } = card.outcomes[at]!;
      const { answer } = item;
      return [
        `### Number ${at + 1}: ${item.skill}`,
        `Task: ${item.task}`,
        ...(item.text ? [`About: ${item.text}`] : []),
        ...(answer.by === "fix" ? [`Parts: ${answer.parts.join(" | ")}`] : []),
        ...(answer.by === "pick" ? [`Options: ${answer.options.join(" | ")}`] : []),
        `One right answer: ${item.solution}`,
        ...(why.length ? [`Checked already: ${why.join(" ")}`] : []),
        `Their answer:\n"""\n${saidText(item, reply)}\n"""`,
        ...(reply.by === "draw" ? [`The picture is the attached ${pictureName(at)}.`] : []),
      ].join("\n");
    }),
    ...(done.length ? [`Judged before, for your overview:\n${done.join("\n")}`] : []),
  ].join("\n\n");
}

export const JudgeInput = {
  id: z.string().describe("The set id"),
  answers: z
    .array(
      z.object({
        number: z.number().int().min(1),
        verdict: z
          .enum(Object.keys(VERDICTS) as [Verdict, ...Verdict[]])
          .describe(
            "correct: right, and natural here. acceptable: it works and people understand it, but something is off. not yet: wrong, or wrong for this situation",
          ),
        why: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .describe("The one thing that decided it, quoting their words"),
        better: z.string().trim().max(600).optional().describe("How you would say or do it"),
        source: z.url().optional().describe("The page you checked it on, if you did"),
      }),
    )
    .min(1)
    .max(8),
};

/** Something the user practices, and when it comes back. */
export type Practice = {
  skill: string;
  /** The day it comes back, such as 2027-01-04. */
  due: string;
  /** On how many different days in a row it was right. */
  streak: number;
  lastOn: string;
  /** The last day it was not right. */
  missedOn: string | null;
  last: { task: string; said: string; verdict: Verdict | "skipped"; why: string };
};
/** Right on one more day each. After the last one it stops coming back. */
const DAYS = [3, 7, 21, 60];
export const UNDERSTOOD = 2;
export const isUnderstood = (p: Pick<Practice, "streak">) => p.streak >= UNDERSTOOD;
export const isDue = (p: Practice, today: string) => p.due <= today;
export const NEVER = "9999-12-31";

const plus = (day: string, days: number) => Temporal.PlainDate.from(day).add({ days }).toString();

/** Right twice on one day proves no more than once, and a mistake always comes back tomorrow. */
export function practiced(
  before: Practice | null,
  skill: string,
  last: Practice["last"],
  today: string,
): Practice {
  const wasRightToday = before && before.streak > 0 && before.lastOn === today;
  const right = last.verdict === "correct";
  const missedOn = right ? (before?.missedOn ?? null) : today;
  const streak = !right
    ? 0
    : missedOn === today
      ? 0
      : (before?.streak ?? 0) + (wasRightToday ? 0 : 1);
  const days = DAYS[streak - 1];
  const due = !streak ? plus(today, 1) : days ? plus(today, days) : NEVER;
  return { skill, due, streak, lastOn: today, missedOn, last };
}
