"use client";
import { Accordion } from "@base-ui/react/accordion";
import { Checkbox } from "@base-ui/react/checkbox";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ChevronDown } from "@/lib/icons";
import { ease } from "@/lib/motion";
import { useControllableState } from "@/lib/use-controllable-state";

export type ChecklistTask = {
  id: string;
  title: string;
  description?: React.ReactNode;
  /** A short line under the title, also while the row is closed. */
  note?: string;
  /** Longer content under the description. */
  details?: React.ReactNode;
  /** Shown beside the title in place of the minutes. */
  tag?: React.ReactNode;
  /** What does the task, shown in the open row. */
  action?: React.ReactNode;
  /** Rough minutes to finish, summed into “about N min left”. */
  minutes?: number;
  /** Shown with a tag and left out of the progress: the checklist completes without it. */
  optional?: boolean;
};

export type UseChecklistOptions = {
  tasks: ChecklistTask[];
  /** Ids of the finished tasks (controlled). */
  completed?: string[];
  defaultCompleted?: string[];
  onCompletedChange?: (completed: string[]) => void;
};

/** Progress, the next task and the setter, without the card. */
export function useChecklist({ tasks, completed, defaultCompleted = [], onCompletedChange }: UseChecklistOptions) {
  const [done, setDone] = useControllableState<string[]>({ value: completed, defaultValue: defaultCompleted, onChange: onCompletedChange });
  const isDone = (id: string) => done.includes(id);
  const setTask = (id: string, value: boolean) =>
    setDone((prev) => (value ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)));
  const required = tasks.filter((t) => !t.optional);
  const count = required.filter((t) => done.includes(t.id)).length;
  return {
    completed: done,
    isDone,
    setTask,
    /** Finished required tasks. Optional ones never count. */
    count,
    total: required.length,
    complete: required.length > 0 && count === required.length,
    next: tasks.find((t) => !done.includes(t.id))?.id ?? null,
    minutesLeft: required.filter((t) => !done.includes(t.id)).reduce((sum, t) => sum + (t.minutes ?? 0), 0),
  };
}

/**
 * The task rows of the “Get started” card. The next task is open, and finishing
 * one ticks it, strikes it through and moves on.
 */
export function ChecklistRows({ tasks, completed, defaultCompleted, onCompletedChange }: UseChecklistOptions) {
  const list = useChecklist({ tasks, completed, defaultCompleted, onCompletedChange });
  const [expanded, setExpanded] = useState<string | null>(() => list.next);
  const reduce = useReducedMotion();

  // When the open task becomes done (by its checkbox, its action or the parent),
  // hold long enough to see the tick, then move to the next one. Opening another
  // row in the meantime cancels the move.
  const doneKey = list.completed.join("\u0000");
  const prevDone = useRef(list.completed);
  useEffect(() => {
    const was = prevDone.current;
    prevDone.current = list.completed;
    if (!expanded || was.includes(expanded) || !list.completed.includes(expanded)) return;
    const from = tasks.findIndex((t) => t.id === expanded);
    const rest = [...tasks.slice(from + 1), ...tasks.slice(0, from)];
    const next = rest.find((t) => !list.completed.includes(t.id))?.id ?? null;
    const timer = window.setTimeout(() => setExpanded(next), reduce ? 200 : 460);
    return () => window.clearTimeout(timer);
    // doneKey stands in for the array so a parent re-render with equal contents doesn't reset the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneKey, expanded]);

  return (
    <Accordion.Root value={expanded ? [expanded] : []} onValueChange={(v) => setExpanded((v[0] as string | undefined) ?? null)}>
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} done={list.isDone(task.id)} setTask={list.setTask} />
      ))}
    </Accordion.Root>
  );
}

function TaskRow({ task, done, setTask }: { task: ChecklistTask; done: boolean; setTask: (id: string, value: boolean) => void }) {
  const reduce = useReducedMotion();
  return (
      <Accordion.Item value={task.id} data-done={done ? "" : undefined} className="group/task border-b border-line last:border-b-0">
        <Accordion.Header className="flex items-center pl-4 transition-colors duration-150 hover:bg-hover">
          <Checkbox.Root
            checked={done}
            onCheckedChange={(checked) => setTask(task.id, checked)}
            aria-label={`Mark “${task.title}” as done`}
            className={cn(
              "group/check relative grid size-[18px] shrink-0 place-items-center rounded-full border border-fg-4 text-frame outline-none",
              "transition-[border-color,scale] duration-150 hover:border-fg-3 active:scale-[0.88] active:duration-75",
              "focus-visible:outline-solid focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3",
              "data-checked:border-fg",
              // Draws at 18px, catches a 44px finger.
              "before:absolute before:-inset-3 before:content-[''] pointer-fine:before:-inset-1",
            )}
          >
            {/* The fill grows from the center, then the tick draws over it. */}
            <span
              aria-hidden
              className={cn(
                "absolute inset-[-1px] rounded-full bg-fg transition-[scale,opacity] duration-200 ease-out-expo",
                "scale-50 opacity-0 group-data-checked/check:scale-100 group-data-checked/check:opacity-100",
                "motion-reduce:scale-100",
              )}
            />
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="relative">
              <motion.path
                d="M3.5 8.5 6.5 11.5 12.5 4.5"
                initial={false}
                animate={{ pathLength: done ? 1 : 0, opacity: done ? 1 : 0 }}
                transition={
                  reduce
                    ? { duration: 0.12 }
                    : done
                      ? { pathLength: { duration: 0.28, ease: ease.out, delay: 0.08 }, opacity: { duration: 0.05, delay: 0.08 } }
                      : { duration: 0.1 }
                }
              />
            </svg>
          </Checkbox.Root>
          <Accordion.Trigger
            className={cn(
              "group/trigger ml-2 flex min-h-11 min-w-0 flex-1 items-center gap-2 mr-1.5 self-stretch rounded-md py-2.5 pl-1.5 pr-2 text-left outline-none",
              "focus-visible:outline-solid focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-fg-3",
            )}
          >
            <span className="relative min-w-0 flex-1">
              <span
                className={cn(
                  "relative inline text-[15px] leading-[1.4] transition-colors duration-200",
                  done ? "text-fg-3" : "text-fg",
                )}
              >
                {task.title}
                {/* A strike that draws left to right, and retracts if the task is unticked. */}
                <span
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute left-0 right-0 top-[55%] h-px origin-left bg-current opacity-70",
                    "transition-[scale] duration-300 ease-out-expo motion-reduce:transition-none",
                    done ? "scale-x-100 delay-75" : "scale-x-0",
                  )}
                />
              </span>
              {task.note && <span className="mt-0.5 block text-[14px] leading-5 text-fg-2">{task.note}</span>}
            </span>
            {task.optional && (
              <span className="shrink-0 rounded-full border border-line-2 px-1.5 py-px text-[10.5px] leading-[14px] text-fg-3">Optional</span>
            )}
            {!done && task.tag}
            {task.minutes != null && !done && !task.tag && (
              <span className="tabular shrink-0 text-[11.5px] text-fg-4 max-[360px]:hidden">{task.minutes} min</span>
            )}
            <ChevronDown
              className="shrink-0 text-fg-3 transition-transform duration-200 ease-out-expo group-data-[panel-open]/trigger:rotate-180 motion-reduce:transition-none"
            />
          </Accordion.Trigger>
        </Accordion.Header>
        <Accordion.Panel
          className={cn(
            "h-[var(--accordion-panel-height)] overflow-hidden",
            "transition-[height,opacity] duration-[260ms] ease-in-out-quart",
            "data-starting-style:h-0 data-starting-style:opacity-0 data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-200",
          )}
        >
          <div className="pb-3.5 pl-12 pr-4">
            {task.description && <p className="text-[15px] leading-[1.5] text-fg-2 text-pretty">{task.description}</p>}
            {task.details}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!done && task.action}
              <button
                type="button"
                onClick={() => setTask(task.id, !done)}
                className={cn(
                  "inline-flex h-7 items-center rounded-md px-2 text-[12px] font-medium text-fg-2 outline-none",
                  "transition-[background-color,color,scale] duration-150 hover:bg-hover hover:text-fg active:scale-[0.97] active:duration-75",
                  "focus-visible:outline-solid focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3",
                )}
              >
                {done ? "Mark as not done" : task.optional ? "Skip" : "Mark as done"}
              </button>
            </div>
          </div>
        </Accordion.Panel>
      </Accordion.Item>
  );
}
