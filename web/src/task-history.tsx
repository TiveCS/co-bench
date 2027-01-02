import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState } from "react";
import { MAX_UPDATE, type PlanEdit, type Task, type Update, workedOn } from "../../shared/plans.ts";
import { RESULTS } from "../../shared/cards.ts";
import type { Reviewed } from "./review.tsx";
import { Field } from "./tables.tsx";
import { dayKey, dayTitle, spanText, timeTitle } from "./time.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const daysOf = (reviews: Reviewed[]) =>
  reviews.flatMap(({ turn }) => (turn.startedAt ? [dayKey(turn.startedAt)] : []));

/** "Jan 1 to Jan 3" for a finished task, and since when for one that was started. */
export function workedText(task: Task, reviews: Reviewed[]): string | undefined {
  const worked = workedOn(task, daysOf(reviews), dayKey);
  if (!worked) return undefined;
  if (task.done) return spanText(worked);
  return `Started ${dayTitle(worked.from).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())}`;
}

const whenOf = ({ day, at }: Update) =>
  at && dayKey(at) === day
    ? { day, when: timeTitle(at), order: at }
    : { day, when: dayTitle(day), order: day };

type Row = {
  key: string;
  day: string;
  /** To put those of one day in order. */ order?: string;
  when: string;
  text: string;
  change?: Update | "done";
};

/** What was done for a task, day by day. Co-Bench and the agent fill it, and the user can correct it. */
export function TaskHistory({
  task,
  reviews,
  today,
  onEdit,
}: {
  task: Task;
  reviews: Reviewed[];
  today: string;
  onEdit: (edits: PlanEdit[], said: string) => void;
}) {
  /** The key of the row being changed, "new" for one being added. */
  const [changing, setChanging] = useState<string | null>(null);
  const rows: Row[] = [
    ...(task.updates ?? []).map((u) => ({
      key: u.id,
      // A day that was corrected later no longer fits the time it was written down.
      ...whenOf(u),
      text: u.note || "Worked on it",
      change: u,
    })),
    ...reviews.flatMap(({ turn, card }, i) =>
      turn.startedAt
        ? [
            {
              key: `review-${i}`,
              day: dayKey(turn.startedAt),
              order: turn.startedAt,
              when: timeTitle(turn.startedAt),
              text: `Work reviewed: ${RESULTS[card.result]}`,
            },
          ]
        : [],
    ),
  ].toSorted((a, b) => a.day.localeCompare(b.day) || (a.order ?? "").localeCompare(b.order ?? ""));
  if (task.doneAt)
    rows.push({
      key: "done",
      day: dayKey(task.doneAt),
      when: timeTitle(task.doneAt),
      text: "Finished",
      change: "done",
    });
  const close = () => setChanging(null);
  const save = (update: Update, said: string) => {
    onEdit([{ do: "set update", id: task.id, update }], said);
    close();
  };
  return (
    <section aria-label="History" className="mt-4 flex min-w-0 flex-col gap-2">
      {!!rows.length && <p className="text-[15px] font-medium">History</p>}
      {!!rows.length && (
        <ol className="flex flex-col divide-y divide-line">
          {rows.map(({ key, day, when, text, change }) => (
            <li key={key} className="py-2">
              {change && changing === key ? (
                <UpdateForm
                  day={day}
                  note={change === "done" ? undefined : change.note}
                  today={today}
                  onClose={close}
                  onSave={(to) => {
                    if (change !== "done") return save({ ...change, ...to }, "History changed");
                    if (to.day !== day)
                      onEdit(
                        [{ do: "set task", id: task.id, task: { doneAt: to.day } }],
                        "History changed",
                      );
                    close();
                  }}
                  onDelete={
                    change === "done"
                      ? undefined
                      : () => {
                          onEdit(
                            [{ do: "remove update", id: task.id, update: change.id }],
                            "Update deleted",
                          );
                          close();
                        }
                  }
                />
              ) : (
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <p className="text-[15px] leading-5">{text}</p>
                    <p className="text-[14px] leading-5 text-fg-2">{when}</p>
                  </div>
                  {change && (
                    <Button
                      aria-label={`Change: ${text}, ${when}`}
                      leadingIcon={<PencilSimpleIcon size={16} />}
                      onClick={() => setChanging(key)}
                    >
                      Change
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {changing === "new" ? (
        <UpdateForm
          day={today}
          note=""
          today={today}
          onClose={close}
          onSave={({ day, note = "" }) =>
            save(
              {
                id: crypto.randomUUID().slice(0, 8),
                day,
                note,
                ...(day === today && { at: new Date().toISOString() }),
              },
              "Update added",
            )
          }
        />
      ) : (
        <Button
          className="self-start"
          leadingIcon={<PlusIcon size={16} />}
          onClick={() => setChanging("new")}
        >
          Add an update
        </Button>
      )}
    </section>
  );
}

function UpdateForm({
  day: firstDay,
  note: firstNote,
  today,
  onSave,
  onClose,
  onDelete,
}: {
  day: string;
  /** Left out where only the day can change. */
  note?: string;
  today: string;
  onSave: (to: { day: string; note?: string }) => void;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const [day, setDay] = useState(firstDay);
  const [note, setNote] = useState(firstNote);
  // A browser lets the user type a day after the last one it offers.
  const fits = !!day && day <= today;
  return (
    <form
      aria-label="Update"
      className="flex min-w-0 flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (fits) onSave({ day, ...(note !== undefined && { note: note.trim() }) });
      }}
    >
      {note !== undefined && (
        <Field label="What did you do?">
          <Input
            autoFocus
            aria-label="What did you do?"
            value={note}
            onValueChange={setNote}
            maxLength={MAX_UPDATE}
          />
        </Field>
      )}
      <Field label={day > today ? "Day, not after today" : "Day"}>
        <Input aria-label="Day" type="date" max={today} value={day} onValueChange={setDay} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!fits}>
          Save
        </Button>
        <Button onClick={onClose}>Cancel</Button>
        {onDelete && (
          <Button leadingIcon={<TrashIcon size={16} />} onClick={onDelete}>
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}
