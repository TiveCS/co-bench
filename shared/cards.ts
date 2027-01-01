import { z } from "zod";
import type { Claim } from "./claims.ts";
import type { Exercises } from "./exercises.ts";
import type { TableCard } from "./tables.ts";
import { PurposeInput, purposeText } from "./purpose.ts";

// What the agent can put under an answer. It fills in the content, and the page decides how it looks.

const Drawing = z
  .string()
  .startsWith("<svg")
  .max(8000)
  .optional()
  .describe(
    'A simple drawing as SVG, with xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"',
  );
const SourceId = z.string().optional().describe("Shows the picture of this saved source");

export const ICONS = [
  "book",
  "browser",
  "code",
  "database",
  "flag",
  "folder",
  "lock",
  "network",
  "pencil",
  "server",
  "star",
  "user",
] as const;

export const StepsInput = {
  title: z.string().min(1).max(60),
  purpose: PurposeInput.optional().describe("Always set for an exercise. Leave out for a setup"),
  steps: z
    .array(
      z.object({
        title: z.string().min(1).max(60),
        text: z.string().min(1).max(3000).describe("Markdown. One or two sentences, plus code"),
        drawing: Drawing,
        sourceId: SourceId,
        picture: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "Which picture inside that source, such as 3 for picture:3. Without it, its cover",
          ),
      }),
    )
    .min(2)
    .max(8),
};

export const MapInput = {
  title: z.string().min(1).max(60),
  parts: z
    .array(
      z.object({
        id: z.string().min(1).max(20),
        name: z.string().min(1).max(18),
        hint: z.string().max(20).default("").describe("Its job or state in two or three words"),
        about: z.string().min(1).max(200).describe("Shown when the user taps it"),
        here: z.boolean().default(false).describe("True for where the user is now"),
        icon: z.enum(ICONS).optional(),
        sourceId: SourceId,
      }),
    )
    .min(2)
    .max(10),
  links: z
    .array(z.object({ from: z.string(), to: z.string() }))
    .min(1)
    .max(16)
    .describe("Part ids, in the order things happen"),
};

export const ComparisonInput = {
  title: z.string().min(1).max(60),
  options: z.array(z.string().min(1).max(30)).min(2).max(3),
  pick: z.string().optional().describe("The option you recommend, if you do"),
  points: z
    .array(
      z.object({
        name: z.string().min(1).max(30),
        values: z.array(z.string().min(1).max(90)).describe("One for each option, in order"),
      }),
    )
    .min(2)
    .max(7),
  note: z.string().max(240).optional().describe("What this assumes, or a warning"),
};

export const QuestionsInput = {
  questions: z
    .array(
      z.object({
        text: z.string().min(1).max(120),
        several: z
          .boolean()
          .default(false)
          .describe("True when more than one option can be right, so the user can pick several"),
        options: z
          .array(
            z.object({
              name: z.string().min(1).max(40),
              hint: z.string().max(120).default(""),
              drawing: Drawing,
              sourceId: SourceId,
              picture: z.number().int().min(1).optional().describe("Which picture in that source"),
            }),
          )
          .min(2)
          .max(5)
          .describe('Leave out "Other". The page always adds a way to type an own answer'),
        photo: z
          .boolean()
          .optional()
          .describe("True when a photo of the user's own work would answer this better"),
        pick: z
          .array(z.string())
          .optional()
          .describe(
            "The names of the options you advise, with the reason in their hint. Leave it out when only the user can know the answer",
          ),
      }),
    )
    .min(1)
    .max(4),
};

/** In the order of getting better. */
export const RESULTS = {
  "not yet": "Not yet",
  "partly there": "Partly there",
  "good enough": "Good enough",
} as const;
export type Result = keyof typeof RESULTS;

const Point = z.object({
  what: z.string().min(1).max(200).describe("Plain and direct, in the user's words"),
  where: z
    .string()
    .min(1)
    .max(140)
    .describe(
      "The exact place in the work where they can see it, such as: the box at the top left",
    ),
});

export const ReviewInput = {
  taskId: z.string().optional().describe("The task of a plan this work is for, if there is one"),
  title: z.string().min(1).max(80).describe("What you reviewed, such as: 20 boxes"),
  result: z
    .enum(Object.keys(RESULTS) as [Result, ...Result[]])
    .describe(
      "good enough: it does what the task trains. partly there: some of that works and some does not. not yet: the main thing does not work",
    ),
  good: z.array(Point).max(4).describe("Leave it empty when nothing is good yet"),
  missing: z.array(Point).max(4).describe("The one that matters most first"),
  next: z.string().min(1).max(300).describe("One thing to do now, for the first missing point"),
  change: z
    .string()
    .max(200)
    .optional()
    .describe("What is better, the same or worse than in their last try. Only when you saw both"),
  unseen: z
    .string()
    .max(200)
    .optional()
    .describe("What you could not judge, such as a blurry or dark part"),
};

/** The longest reason the user can give. */
export const MAX_WHY = 300;
/** What the user thought of their own work. They said it before the agent judged. */
export type SelfReview = { result: Result; why: string };

type Filled<T extends z.ZodRawShape> = z.infer<z.ZodObject<T>>;
export type Card =
  | ({ kind: "steps" } & Filled<typeof StepsInput>)
  | ({ kind: "map" } & Filled<typeof MapInput>)
  | ({ kind: "comparison" } & Filled<typeof ComparisonInput>)
  | ({ kind: "questions" } & Filled<typeof QuestionsInput>)
  | ({ kind: "review"; mine?: SelfReview } & Filled<typeof ReviewInput>)
  | ({ kind: "exercises" } & Exercises)
  /** What the agent did with a table, or a chart of it. The page draws it as it is now. */
  | ({ kind: "table" } & TableCard)
  /** What was held against its page. Each answer has one at most. */
  | { kind: "claims"; title: string; claims: Claim[] }
  /** Marks where a plan was shown. The page draws it as it is now. Without an id it is the roadmap the space had. */
  | { kind: "roadmap"; title: string; planId?: string };
export type CardOf<K extends Card["kind"]> = Extract<Card, { kind: K }>;
/** Questions end with their answer. Plans have their own place, reviews stay on its tasks, exercises come back, tables have their own page, and claims stay with their note. */
export type KeptCard = Exclude<
  Card,
  { kind: "questions" | "roadmap" | "review" | "exercises" | "claims" | "table" }
>;

/** The card in words, for searching and for the agent to read again. */
export function asText(card: KeptCard): string {
  switch (card.kind) {
    case "steps":
      return [
        ...(card.purpose ? [purposeText(card.purpose)] : []),
        ...card.steps.map((s, i) => `## ${i + 1}. ${s.title}\n\n${s.text}`),
      ].join("\n\n");
    case "map": {
      const name = (id: string) => card.parts.find((p) => p.id === id)?.name ?? id;
      return [
        ...card.parts.map(
          (p) => `- **${p.name}**${p.hint && ` (${p.hint})`}${p.here ? " [here]" : ""}: ${p.about}`,
        ),
        "",
        ...card.links.map((l) => `- ${name(l.from)} → ${name(l.to)}`),
      ].join("\n");
    }
    case "comparison": {
      const row = (cells: string[]) =>
        `| ${cells.map((c) => c.replaceAll("|", "/")).join(" | ")} |`;
      return [
        row(["", ...card.options]),
        row(["", ...card.options].map(() => "---")),
        ...card.points.map((p) => row([p.name, ...p.values])),
        ...(card.pick ? ["", `Pick: ${card.pick}`] : []),
        ...(card.note ? ["", card.note] : []),
      ].join("\n");
    }
  }
}

/** Says what is wrong in words the agent can fix, or returns null. */
export function problem(
  card: Card,
  hasPicture: (sourceId: string, number?: number) => boolean,
  isWritable: (character: string) => boolean,
): string | null {
  const shown: { sourceId?: string; picture?: number }[] =
    card.kind === "steps"
      ? card.steps
      : card.kind === "map"
        ? card.parts
        : card.kind === "exercises"
          ? card.items
          : card.kind === "questions"
            ? card.questions.flatMap((q) => q.options)
            : [];
  const missing = shown.find((s) => s.sourceId && !hasPicture(s.sourceId, s.picture));
  if (missing)
    return `Source ${missing.sourceId} is not in the library or has no ${missing.picture ? `picture:${missing.picture}` : "picture"}. Leave it out.`;
  if (card.kind === "comparison") {
    const uneven = card.points.find((p) => p.values.length !== card.options.length);
    if (uneven) return `"${uneven.name}" needs exactly ${card.options.length} values.`;
    if (card.pick && !card.options.includes(card.pick))
      return "pick must be one of the options, word for word.";
  }
  if (card.kind === "review") {
    if (card.result !== "good enough" && !card.missing.length)
      return `"${card.result}" needs at least one point in missing. If nothing is missing, it is good enough.`;
    if (card.result !== "not yet" && !card.good.length)
      return `"${card.result}" needs at least one point in good. If nothing is good, it is not yet.`;
  }
  if (card.kind === "exercises")
    for (const [i, { answer }] of card.items.entries()) {
      const where = `Number ${i + 1}`;
      if (answer.by === "pick" && !answer.options.includes(answer.right))
        return `${where}: right must be one of the options, word for word.`;
      if (answer.by === "fix" && answer.wrong > answer.parts.length)
        return `${where}: wrong must be the number of a part, up to ${answer.parts.length}.`;
      if (answer.by === "fix" && answer.right.includes(answer.parts[answer.wrong - 1]!))
        return `${where}: the wrong part is also in right.`;
      if (answer.by === "draw" && answer.character && !isWritable(answer.character))
        return `${where}: Co-Bench has strokes only for single kanji and kana. Leave character out, and judge the drawing yourself.`;
    }
  if (card.kind === "questions") {
    const lost = card.questions.find((q) =>
      q.pick?.some((p) => !q.options.some((o) => o.name === p)),
    );
    if (lost) return `pick in "${lost.text}" must name its options, word for word.`;
    const many = card.questions.find((q) => !q.several && (q.pick?.length ?? 0) > 1);
    if (many) return `"${many.text}" takes one answer, so pick only one.`;
  }
  if (card.kind === "map") {
    const ids = new Set(card.parts.map((p) => p.id));
    if (ids.size !== card.parts.length) return "Each part needs its own id.";
    const lost = card.links.flatMap((l) => [l.from, l.to]).find((id) => !ids.has(id));
    if (lost) return `A link names "${lost}", which is not a part.`;
  }
  return null;
}
