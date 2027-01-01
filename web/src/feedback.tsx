import { ChatCenteredTextIcon } from "@phosphor-icons/react/dist/csr/ChatCenteredText";
import { useState } from "react";
import type { CardOf } from "../../shared/cards.ts";
import { type Verdict, VERDICTS } from "../../shared/exercises.ts";
import { type Plan, tasksOf } from "../../shared/plans.ts";
import type { Turn } from "../../shared/types.ts";
import { feltAs, judgeOf, ResultBadge, type Reviewed, ReviewPoints, Work } from "./review.tsx";
import { timeTitle } from "./time.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

type Entry = { key: string; at: string } & (
  | ({ kind: "review" } & Reviewed)
  | { kind: "exercises"; card: CardOf<"exercises"> }
  | { kind: "done"; title: string; plan: string }
);

/** Everything that says how it went, the newest first. */
function entriesOf(turns: Turn[], plans: Plan[]): Entry[] {
  const answeredAt = new Map(
    turns.flatMap((t) =>
      t.about.flatMap((s) => (s.kind === "answers" ? [[s.text, t.startedAt] as const] : [])),
    ),
  );
  const fromTurns = turns.flatMap((turn) =>
    turn.cards.flatMap((card, i): Entry[] => {
      const key = `${turn.id}:${i}`;
      const at = turn.finishedAt ?? turn.startedAt ?? "";
      if (card.kind === "review") return [{ kind: "review", key, at, turn, card }];
      if (card.kind !== "exercises" || !card.outcomes.some((o) => o?.verdict)) return [];
      return [{ kind: "exercises", key, at: answeredAt.get(key) ?? at, card }];
    }),
  );
  const done = plans.flatMap((plan) =>
    tasksOf(plan).flatMap(({ id, title, doneAt }): Entry[] =>
      doneAt ? [{ kind: "done", key: id, at: doneAt, title, plan: plan.goal }] : [],
    ),
  );
  return [...fromTurns, ...done].toSorted((a, b) => b.at.localeCompare(a.at));
}

/** Where the user's own view and the agent's were the same, and where not. */
function Compared({ entries }: { entries: Entry[] }) {
  const felt = entries.flatMap((e) => (e.kind === "review" && e.card.mine ? [feltAs(e.card)] : []));
  if (!felt.length) return null;
  const count = (as: string) => felt.filter((f) => f === as).length;
  const rows = [
    ["Same result", count("same")],
    ["You were kinder", count("kinder")],
    ["You were stricter", count("stricter")],
  ] as const;
  return (
    <section aria-label="You and the agent" className="flex flex-col gap-2">
      <h3 className="text-[15px] font-medium">You and the agent</h3>
      <dl className="grid grid-cols-3 gap-2">
        {rows.map(([name, n]) => (
          <div
            key={name}
            className="flex min-w-0 flex-col-reverse justify-end gap-1 rounded-xl border border-line-2 bg-raised p-3"
          >
            <dt className="text-[14px] leading-5 text-fg-2">{name}</dt>
            <dd className="text-[20px] leading-6 font-medium tabular">{n}</dd>
          </div>
        ))}
      </dl>
      <p className="text-[14px] leading-5 text-fg-2">
        Either of you can be wrong. Where you differ is the place to look again.
      </p>
    </section>
  );
}

function Line({ entry }: { entry: Entry }) {
  const [open, setOpen] = useState(false);
  const title = entry.kind === "done" ? entry.title : entry.card.title;
  return (
    <li className="flex min-w-0 flex-col gap-2 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <p className="text-[16px] leading-6">{title}</p>
          <p className="text-[14px] leading-5 text-fg-2">
            {[
              entry.at && timeTitle(entry.at),
              entry.kind === "done"
                ? entry.plan
                : entry.kind === "review"
                  ? judgeOf(entry.turn)
                  : "Exercises",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {entry.kind === "review" && <ResultBadge result={entry.card.result} />}
        {entry.kind === "done" && <Badge tone="success">Done</Badge>}
      </div>
      {entry.kind === "exercises" && (
        <p className="text-[14px] leading-5 text-fg-2">
          {(Object.keys(VERDICTS) as Verdict[])
            .map((v) => [v, entry.card.outcomes.filter((o) => o?.verdict === v).length] as const)
            .filter(([, n]) => n)
            .map(([v, n]) => `${n} ${VERDICTS[v].toLowerCase()}`)
            .join(", ")}
        </p>
      )}
      {entry.kind === "review" && (
        <>
          <Button className="self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide the reasons" : "See the reasons"}
          </Button>
          {open && (
            <>
              <Work turn={entry.turn} />
              <ReviewPoints card={entry.card} by={judgeOf(entry.turn)} />
            </>
          )}
        </>
      )}
    </li>
  );
}

const PAGE = 40;

export function FeedbackPanel({
  turns,
  plans,
  open,
  onOpenChange,
}: {
  turns: Turn[];
  plans: Plan[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [most, setMost] = useState(PAGE);
  const entries = open ? entriesOf(turns, plans) : [];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={560} maxWidth={800} resizable>
        <SheetHeader>
          <SheetTitle>Feedback</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {open && !entries.length && (
            <EmptyState
              variant="first-use"
              icon={<ChatCenteredTextIcon size={20} />}
              heading="No feedback yet"
              description="Reviews of your work, exercises and the tasks you finish come here, with the time."
            />
          )}
          <div className="flex min-w-0 flex-col gap-5 pb-8">
            <Compared entries={entries} />
            <ul className="flex flex-col divide-y divide-line">
              {entries.slice(0, most).map((entry) => (
                <Line key={`${entry.kind}:${entry.key}`} entry={entry} />
              ))}
            </ul>
            {entries.length > most && (
              <Button className="self-start" onClick={() => setMost(most + PAGE)}>
                Show older
              </Button>
            )}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
