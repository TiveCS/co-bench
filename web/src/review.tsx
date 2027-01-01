import { useState } from "react";
import { type CardOf, MAX_WHY, type Result, RESULTS, type SelfReview } from "../../shared/cards.ts";
import type { Task } from "../../shared/plans.ts";
import type { Subject, Turn } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChoiceChip, ChoiceChips } from "@/components/ui/choice-chips";
import { Input } from "@/components/ui/input";
import { Lightbox, LightboxTrigger } from "@/components/ui/lightbox";
import { api } from "./api.ts";
import { hasImage } from "./attachments.tsx";
import { timeText } from "./time.ts";
import { modelName } from "./usage.tsx";

type Review = CardOf<"review">;
/** A review and the message that held the work. */
export type Reviewed = { turn: Turn; card: Review };

const TONE = { "not yet": "danger", "partly there": "warning", "good enough": "success" } as const;

/** Who judged. */
export const judgeOf = (turn: Turn) => (turn.usage ? modelName(turn.usage.model) : "The agent");

const ORDER = Object.keys(RESULTS) as Result[];
/** How the user judged their own work, next to the agent. */
export function feltAs({ mine, result }: Review) {
  const gap = mine ? ORDER.indexOf(mine.result) - ORDER.indexOf(result) : 0;
  return gap > 0 ? "kinder" : gap < 0 ? "stricter" : "same";
}
const FELT = {
  same: "You both came to the same result.",
  kinder: "You were kinder than the agent. Check the missing points in your work.",
  stricter: "You were stricter than the agent. Check the good points in your work.",
};

/** Every review of each task, oldest first. */
export function reviewsByTask(turns: Turn[]): Map<string, Reviewed[]> {
  const all = turns.flatMap((turn) =>
    turn.cards.flatMap((card) => (card.kind === "review" ? [{ turn, card }] : [])),
  );
  return Map.groupBy(
    all.filter((r) => r.card.taskId),
    (r) => r.card.taskId!,
  );
}

export const ResultBadge = ({ result }: Pick<Review, "result">) => (
  <Badge tone={TONE[result]}>{RESULTS[result]}</Badge>
);

function Points({ name, points }: { name: string; points: Review["good"] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <dt className="text-[14px] text-fg-2">{name}</dt>
      {points.length ? (
        points.map(({ what, where }) => (
          <dd key={what} className="text-[16px] leading-6 break-words">
            {what}
            <span className="block text-[14px] leading-5 text-fg-2">See it: {where}</span>
          </dd>
        ))
      ) : (
        <dd className="text-[16px] leading-6">Nothing yet.</dd>
      )}
    </div>
  );
}

const Line = ({ name, text }: { name: string; text?: string }) =>
  text && (
    <div className="flex flex-col gap-1.5">
      <dt className="text-[14px] text-fg-2">{name}</dt>
      <dd className="text-[16px] leading-6 break-words">{text}</dd>
    </div>
  );

function Both({ card, by }: { card: Review; by: string }) {
  if (!card.mine) return null;
  const rows = [
    { who: "You, first", result: card.mine.result, why: card.mine.why },
    { who: by, result: card.result, why: "" },
  ];
  return (
    <section
      aria-label="Both views"
      className="flex flex-col gap-3 rounded-xl border border-line-2 p-3"
    >
      {rows.map(({ who, result, why }) => (
        <div key={who} className="flex flex-col gap-1">
          <p className="flex flex-wrap items-center justify-between gap-2 text-[15px]">
            {who} <ResultBadge result={result} />
          </p>
          {why && <p className="text-[14px] leading-5 break-words text-fg-2">{why}</p>}
        </div>
      ))}
      <p className="text-[14px] leading-5">{FELT[feltAs(card)]}</p>
    </section>
  );
}

export function ReviewPoints({ card, by }: { card: Review; by: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Both card={card} by={by} />
      <dl className="flex flex-col gap-4">
        <Points name="Good" points={card.good} />
        {!!card.missing.length && <Points name="Missing" points={card.missing} />}
        <Line name="Since your last try" text={card.change} />
        <Line name="I could not judge" text={card.unseen} />
        <Line name="Do next" text={card.next} />
      </dl>
    </div>
  );
}

const when = (turn: Turn) => (turn.startedAt ? timeText(turn.startedAt) : "before");

export function Work({ turn }: { turn: Turn }) {
  const images = turn.attachments.filter(hasImage);
  if (!images.length) return null;
  return (
    <Lightbox
      images={images.map((a) => ({ src: api.attachment(turn, a), alt: a.name, ...a.image }))}
    >
      <div className="flex flex-wrap gap-2">
        {images.map((a, i) => (
          <LightboxTrigger key={a.id} index={i} className="size-16" />
        ))}
      </div>
    </Lightbox>
  );
}

/** The newest review of a task, with the ones before it a press away. */
export function TaskReviews({ reviews }: { reviews: Reviewed[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const latest = reviews.at(-1)!;
  const key = ({ turn, card }: Reviewed) => `${turn.id}:${turn.cards.indexOf(card)}`;
  return (
    <section aria-label="Reviews" className="mt-4 flex flex-col gap-4 border-t border-line pt-4">
      <p className="text-[14px] text-fg-2">
        Reviewed {when(latest.turn)}, by {judgeOf(latest.turn)}
      </p>
      <Work turn={latest.turn} />
      <ReviewPoints card={latest.card} by={judgeOf(latest.turn)} />
      {reviews
        .slice(0, -1)
        .toReversed()
        .map((r) => (
          <div key={key(r)} className="flex flex-col gap-4">
            <Button
              className="self-start"
              aria-expanded={open === key(r)}
              onClick={() => setOpen(open === key(r) ? null : key(r))}
            >
              {open === key(r) ? "Hide" : "See"} {when(r.turn)}: {RESULTS[r.card.result]}
            </Button>
            {open === key(r) && (
              <>
                <Work turn={r.turn} />
                <ReviewPoints card={r.card} by={judgeOf(r.turn)} />
              </>
            )}
          </div>
        ))}
    </section>
  );
}

const ofSelf = (task: Task, self: SelfReview): Subject => ({
  kind: "self",
  title: `You: ${RESULTS[self.result]}`,
  sourceId: null,
  picture: null,
  text: "",
  self: { ...self, taskId: task.id },
});

/** Asks what the user thinks of their own work, before the agent looks. It is a tag on the message, so it is never lost with it. */
export function JudgeYourself({
  task,
  given,
  onGive,
}: {
  task: Task;
  given?: SelfReview;
  onGive: (self: Subject | null) => void;
}) {
  return (
    <section
      aria-label="Your own view"
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-line-2 bg-raised p-4"
    >
      <div>
        <h3 className="text-[15px] leading-5 font-medium">First, what do you think of it?</h3>
        <p className="mt-1 text-[14px] leading-5 text-fg-2">
          You can skip this. The agent sees it only after it has judged.
        </p>
      </div>
      <ChoiceChips
        aria-label="How good is it?"
        multiple={false}
        clearable={false}
        value={given ? [given.result] : []}
        onValueChange={([result]) =>
          onGive(result ? ofSelf(task, { result: result as Result, why: given?.why ?? "" }) : null)
        }
      >
        {ORDER.map((r) => (
          <ChoiceChip key={r} value={r}>
            {RESULTS[r]}
          </ChoiceChip>
        ))}
      </ChoiceChips>
      {given && (
        <Input
          aria-label="Why do you think so?"
          placeholder="Why? For example: the lines wobble"
          maxLength={MAX_WHY}
          value={given.why}
          onValueChange={(why) => onGive(ofSelf(task, { ...given, why }))}
        />
      )}
    </section>
  );
}
