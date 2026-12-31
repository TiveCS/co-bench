import { useState } from "react";
import { type CardOf, RESULTS } from "../../shared/cards.ts";
import type { Turn } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Lightbox, LightboxTrigger } from "@/components/ui/lightbox";
import { api } from "./api.ts";
import { hasImage } from "./attachments.tsx";

type Review = CardOf<"review">;
/** A review and the message that held the work. */
export type Reviewed = { turn: Turn; card: Review };

const TONE = { "not yet": "danger", "partly there": "warning", "good enough": "success" } as const;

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

export function ReviewPoints({ card }: { card: Review }) {
  return (
    <dl className="flex flex-col gap-4">
      <Points name="Good" points={card.good} />
      {!!card.missing.length && <Points name="Missing" points={card.missing} />}
      <Line name="Since your last try" text={card.change} />
      <Line name="I could not judge" text={card.unseen} />
      <Line name="Do next" text={card.next} />
    </dl>
  );
}

const day = (turn: Turn) =>
  turn.startedAt
    ? new Date(turn.startedAt).toLocaleDateString("en", { day: "numeric", month: "short" })
    : "";

function Work({ turn }: { turn: Turn }) {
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
      <p className="text-[14px] text-fg-2">Reviewed on {day(latest.turn)}</p>
      <Work turn={latest.turn} />
      <ReviewPoints card={latest.card} />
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
              {open === key(r) ? "Hide" : "See"} {day(r.turn)}: {RESULTS[r.card.result]}
            </Button>
            {open === key(r) && (
              <>
                <Work turn={r.turn} />
                <ReviewPoints card={r.card} />
              </>
            )}
          </div>
        ))}
    </section>
  );
}
