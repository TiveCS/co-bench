import { useState } from "react";
import { isDue, isUnderstood, NEVER, type Practice, VERDICTS } from "../../shared/exercises.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { TwoStepConfirm } from "@/components/ui/two-step-confirm";

export const PRACTICE_DUE = "Practice with me what is due today";
const NAMED = 3;
const things = (n: number) => (n === 1 ? "1 thing" : `${n} things`);

/** Says what is due. Later means tomorrow. */
export function PracticeNotice({
  spaceId,
  due,
  today,
  onPractice,
}: {
  spaceId: string;
  due: Practice[];
  today: string;
  onPractice: () => void;
}) {
  const key = `co-bench:practice-later:${spaceId}`;
  const [later, setLater] = useState(() => localStorage.getItem(key));
  if (!due.length || later === today) return null;
  const more = due.length - NAMED;
  return (
    <section aria-label="Practice">
      <Callout title={`${things(due.length)} to practice today`}>
        <p className="break-words">
          {due
            .slice(0, NAMED)
            .map((p) => p.skill)
            .join(", ")}
          {more > 0 && `, and ${more} more`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" onClick={onPractice}>
            Practice
          </Button>
          <Button
            onClick={() => {
              localStorage.setItem(key, today);
              setLater(today);
            }}
          >
            Not today
          </Button>
        </div>
      </Callout>
    </section>
  );
}

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });
const dayOf = (day: string) => DATE.format(new Date(day));

/** Everything that was practiced in this space, and when it comes back. */
export function PracticePanel({
  practice,
  today,
  busy,
  open,
  onOpenChange,
  onPractice,
  onStop,
}: {
  practice: Practice[];
  today: string;
  busy: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPractice: () => void;
  onStop: (skill: string) => void;
}) {
  const due = practice.filter((p) => isDue(p, today));
  const rest = practice.filter((p) => !isDue(p, today));
  const groups = [
    { name: "Due today", items: due },
    { name: "Learning", items: rest.filter((p) => !isUnderstood(p)) },
    { name: "Understood", items: rest.filter(isUnderstood) },
  ].filter((g) => g.items.length);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={480} maxWidth={720} resizable>
        <SheetHeader>
          <SheetTitle>Practice</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-8 pb-6">
            {practice.length ? (
              <p className="text-[14px] leading-5 text-fg-2">
                What you answer in exercises comes back later. It is understood when it was right on
                two different days.
              </p>
            ) : (
              <EmptyState
                heading="Nothing practiced yet"
                description="Ask the agent to quiz you. What you answer shows up here and comes back on a later day."
              />
            )}
            {!!due.length && (
              <Button
                variant="primary"
                className="self-start"
                disabled={busy}
                onClick={onPractice}
              >{`Practice ${things(due.length)}`}</Button>
            )}
            {groups.map(({ name, items }) => (
              <section key={name} className="flex flex-col gap-1">
                <h3 className="text-[15px] font-medium">{`${name}, ${items.length}`}</h3>
                <ul>
                  {items.map((p) => (
                    <li
                      key={p.skill}
                      className="flex flex-col gap-1.5 border-b border-line py-3 last:border-0"
                    >
                      <span className="text-[16px] leading-6 break-words">{p.skill}</span>
                      <span className="text-[14px] leading-5 break-words text-fg-2">
                        {p.last.verdict === "skipped"
                          ? "Last time you did not know it."
                          : `Last time: ${VERDICTS[p.last.verdict]}. ${p.last.verdict === "correct" ? "" : p.last.why}`}
                      </span>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[14px] text-fg-2">
                          {isDue(p, today)
                            ? "Today"
                            : p.due === NEVER
                              ? "Does not come back"
                              : `Back on ${dayOf(p.due)}`}
                        </span>
                        <TwoStepConfirm
                          size="sm"
                          variant="ghost"
                          confirmLabel="Stop asking?"
                          confirmedLabel="Stopped"
                          onConfirm={() => onStop(p.skill)}
                        >
                          Stop asking
                        </TwoStepConfirm>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <p className="text-[13px] leading-5 text-fg-2">
              Japanese strokes:{" "}
              <a
                href="https://kanjivg.tagaini.net"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4"
              >
                KanjiVG
              </a>{" "}
              by Ulrich Apel, CC BY-SA 3.0
            </p>
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
