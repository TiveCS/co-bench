import { z } from "zod";
import { PurposeInput } from "./purpose.ts";

// Plans: what someone wants to reach, in stages with small tasks to tick off. A plan for learning is researched first,
// and its stages say what they build on. A plan with one stage without a name is a plain list.

export const MAX_PLANS = 30;
export const MAX_STAGES = 12;
export const MAX_TASKS = 60;
const MAX_TITLE = 140;
export const MAX_GOAL = 80;
const MAX_HOW = 600;
const MAX_WAIT = 80;
export const MAX_UPDATE = 300;
const MAX_UPDATES = 200;

const isDay = (day: string) => {
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.valueOf()) && at.toISOString().startsWith(day);
};
export const RealDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isDay, "No such day");
const Day = RealDay.or(z.literal("")).describe(
  "The day it has to be done, such as 2027-01-31. Empty takes it away",
);

/** What a task can say. Empty text means nothing. */
const TaskValues = {
  title: z
    .string()
    .trim()
    .min(1)
    .max(MAX_TITLE)
    .describe("One action, such as: Draw 20 boxes from different sides"),
  how: z
    .string()
    .trim()
    .max(MAX_HOW)
    .optional()
    .describe(
      "How to do it and when it is good enough, in plain words. Good enough is judged only by what it trains",
    ),
  purpose: PurposeInput.optional().describe("Always set when the task is practice"),
  minutes: z.number().int().min(1).max(600).optional().describe("Only when it is known"),
  day: Day.optional(),
  wait: z
    .string()
    .trim()
    .max(MAX_WAIT)
    .optional()
    .describe(
      'What has to happen before it can go on, without "until", such as: the owner sends it. Empty when it can',
    ),
  sourceId: z.string().optional().describe("A saved source to use for this task"),
};
const TaskInput = z.object({
  id: z.string().optional().describe("Give the id of a task that stays, so its tick is kept"),
  ...TaskValues,
});

export const PlanInput = {
  goal: z
    .string()
    .trim()
    .min(1)
    .max(MAX_GOAL)
    .describe("What it is for, such as: Move to a new flat. It is the plan's name"),
  learning: z.boolean().describe("True when the plan teaches the user to do something new"),
  stages: z
    .array(
      z.object({
        name: z
          .string()
          .trim()
          .max(40)
          .describe("Empty only when the plan is a plain list with this one stage"),
        result: z
          .string()
          .trim()
          .max(140)
          .optional()
          .describe("What is reached after it. Always set for learning"),
        sourceIds: z
          .array(z.string())
          .max(4)
          .optional()
          .describe(
            "Saved sources that support this stage. Without any, the user of a learning plan sees it is a guess",
          ),
        choice: z
          .string()
          .max(240)
          .optional()
          .describe("Where sources disagree about this stage, and why this way for this user"),
        tasks: z.array(TaskInput).max(20),
      }),
    )
    .min(1)
    .max(MAX_STAGES),
};
export type PlanInput = z.infer<z.ZodObject<typeof PlanInput>>;

/** Something the user did for a task, on a day of their own clock. */
const Update = z.object({
  id: z.string().min(1).max(40),
  day: RealDay,
  note: z.string().trim().max(MAX_UPDATE),
  /** The moment it was written down. It gives the time for as long as it is on that day. */
  at: z.iso.datetime().optional(),
});
export type Update = z.infer<typeof Update>;

export type Task = Omit<z.infer<typeof TaskInput>, "id"> & {
  id: string;
  done: boolean;
  /** When it was ticked, or only the day when that was corrected. Missing for what was ticked before this was saved. */
  doneAt?: string;
  /** What was done for it so far, in any order. */
  updates?: Update[];
  /** The user wrote it or changed it, so the agent does not drop it. */
  mine?: boolean;
  /** Co-Bench asks only once whether the user is stuck here. */
  asked?: boolean;
};
export type Stage = Omit<PlanInput["stages"][number], "tasks"> & { id: string; tasks: Task[] };
type Content = { goal: string; learning: boolean; stages: Stage[] };
export type PlanContent = Content;
export type Plan = Content & {
  id: string;
  /** Set until the user accepts it. `old` is the accepted plan it would replace. */
  draft?: { old: Content | null };
};

/** The next task, when nothing was ticked for a while. */
export type Stuck = { task: Task; days: number };
export const STUCK_DAYS = 7;

/** Every source the stages build on, once. */
export const basisOf = (plan: { stages: { sourceIds?: string[] }[] }) => [
  ...new Set(plan.stages.flatMap((s) => s.sourceIds ?? [])),
];

export const tasksOf = (plan: Pick<Plan, "stages">) => plan.stages.flatMap((s) => s.tasks);

/** The first stage with something left to do, or null when all is done. */
export const currentStage = (plan: Pick<Plan, "stages">) =>
  plan.stages.find((s) => s.tasks.some((t) => !t.done)) ?? null;

export const doneShare = (plan: Pick<Plan, "stages">) => {
  const tasks = tasksOf(plan);
  return tasks.length ? Math.round((tasks.filter((t) => t.done).length / tasks.length) * 100) : 0;
};

/** From the first to the last day the user worked on it, or null when nothing is known. */
export function workedOn(
  task: Task,
  /** The days its work was reviewed, which count as well. */
  reviewed: string[],
  dayOf: (moment: string) => string,
): { from: string; to: string } | null {
  const days = [
    ...(task.updates ?? []).map((u) => u.day),
    ...reviewed,
    ...(task.doneAt ? [dayOf(task.doneAt)] : []),
  ].toSorted();
  return days.length ? { from: days[0]!, to: days.at(-1)! } : null;
}

const DAY = 86_400_000;
export const daysUntil = (day: string, today: string) =>
  Math.round((Date.parse(day) - Date.parse(today)) / DAY);

const SOON = 14;
export type Dated = { plan: Plan; task: Task; days: number };
/** Open tasks that are late or come soon, from every plan that was accepted, the first day first. */
export const comingUp = (plans: Plan[], today: string): Dated[] =>
  plans
    .filter((p) => !p.draft)
    .flatMap((plan) =>
      tasksOf(plan).flatMap((task) => {
        const days = task.day ? daysUntil(task.day, today) : Infinity;
        return !task.done && days <= SOON ? [{ plan, task, days }] : [];
      }),
    )
    .toSorted((a, b) => a.days - b.days);

export class PlanError extends Error {}

/** Values that say nothing go away, so they are never saved. */
const tidy = <T extends Partial<Task>>(task: T): T =>
  Object.fromEntries(Object.entries(task).filter(([, v]) => v !== "" && v !== undefined)) as T;

/** Turns the agent's plan into what is saved. Tasks it names by id keep their tick and what it leaves out. */
export function applyPlan(old: Content | null, plan: PlanInput, newId: () => string): Content {
  const before = new Map(old && tasksOf(old).map((t) => [t.id, t]));
  const stages = new Map(old?.stages.map((s) => [s.name.toLowerCase(), s.id]));
  return {
    goal: plan.goal,
    learning: plan.learning,
    stages: plan.stages.map((stage) => {
      const name = stage.name.toLowerCase();
      const known = stages.get(name);
      stages.delete(name);
      return {
        ...stage,
        id: known ?? newId(),
        tasks: stage.tasks.map(({ id = "", ...task }) => {
          const was = before.get(id);
          // The same id twice would tick two tasks at once.
          if (was) before.delete(id);
          return tidy({ ...was, ...task, id: was?.id ?? newId(), done: was?.done ?? false });
        }),
      };
    }),
  };
}

/** Ticks it or opens it again. The time it was done goes with the tick. */
export const ticked = (task: Task, done: boolean): Task =>
  task.done === done
    ? task
    : tidy({ ...task, done, doneAt: done ? new Date().toISOString() : undefined });

const Id = z.string().min(1).max(40);
const Values = z.object({
  ...TaskValues,
  done: z.boolean(),
  /** Given when a tick is brought back, with the time it had, or with the right day when that is corrected. */
  doneAt: z.iso.datetime().or(RealDay).or(z.literal("")).optional(),
});
const Whole = Values.partial({ done: true }).extend({
  id: Id,
  mine: z.boolean().optional(),
  asked: z.boolean().optional(),
  updates: z.array(Update).max(MAX_UPDATES).optional(),
});
const At = z.number().int().min(0).optional();
/** One change by hand, or by the agent when the plan as a whole stays. */
export const PlanEdit = z.discriminatedUnion("do", [
  z.object({ do: z.literal("rename"), goal: PlanInput.goal }),
  z.object({ do: z.literal("add task"), stage: Id, task: Whole, at: At }),
  z.object({
    do: z.literal("set task"),
    id: Id,
    task: Values.partial(),
    /** The stage it moves to. */
    stage: Id.optional(),
    at: At,
  }),
  z.object({ do: z.literal("remove task"), id: Id }),
  /** Adds one, or changes the one with the same id. */
  z.object({ do: z.literal("set update"), id: Id, update: Update }),
  z.object({ do: z.literal("remove update"), id: Id, update: Id }),
  z.object({
    do: z.literal("add stage"),
    id: Id,
    name: z.string().trim().max(40),
    at: At,
    /** What it held, when removing it is taken back. */
    stage: z
      .object({
        result: z.string().max(140),
        sourceIds: z.array(z.string()).max(4),
        choice: z.string().max(240),
        tasks: z.array(Whole).max(MAX_TASKS),
      })
      .partial()
      .optional(),
  }),
  z.object({ do: z.literal("rename stage"), id: Id, name: z.string().trim().max(40) }),
  z.object({ do: z.literal("remove stage"), id: Id }),
]);
export type PlanEdit = z.infer<typeof PlanEdit>;

/** Makes the changes in a copy, and says which changes take them back. */
export function editPlan<T extends Content>(
  before: T,
  edits: PlanEdit[],
  { mine = false } = {},
): { after: T; undo: PlanEdit[] } {
  const plan = structuredClone(before);
  const undo: PlanEdit[] = [];
  const find = (id: string) => {
    const stage = plan.stages.find((s) => s.tasks.some((t) => t.id === id));
    if (!stage) throw new PlanError("That task is gone.");
    const at = stage.tasks.findIndex((t) => t.id === id);
    return { stage, at, task: stage.tasks[at]! };
  };
  const stageOf = (id: string) => {
    const stage = plan.stages.find((s) => s.id === id);
    if (!stage) throw new PlanError("That part is gone.");
    return stage;
  };
  for (const edit of edits) {
    if (edit.do === "rename") {
      undo.unshift({ do: "rename", goal: plan.goal });
      plan.goal = edit.goal;
    } else if (edit.do === "add task") {
      // Sent twice, it is still one task.
      if (tasksOf(plan).some((t) => t.id === edit.task.id)) continue;
      if (tasksOf(plan).length >= MAX_TASKS)
        throw new PlanError(`A plan holds ${MAX_TASKS} tasks at most. Start another one.`);
      const { tasks } = stageOf(edit.stage);
      const task = tidy({ ...edit.task, done: edit.task.done ?? false, ...(mine && { mine }) });
      tasks.splice(edit.at ?? tasks.length, 0, task);
      undo.unshift({ do: "remove task", id: task.id });
    } else if (edit.do === "set task") {
      const { stage, at, task } = find(edit.id);
      const values = { ...edit.task };
      if (values.done !== undefined) values.doneAt ??= ticked(task, values.done).doneAt ?? "";
      const old = Object.fromEntries(
        Object.keys(values).map((key) => [key, task[key as keyof Task] ?? ""]),
      ) as Partial<Task>;
      undo.unshift({ do: "set task", id: task.id, task: old, stage: stage.id, at });
      const onlyTicked = !Object.keys(edit.task).some((key) => key !== "done" && key !== "doneAt");
      const next = tidy({ ...task, ...values, ...(mine && !onlyTicked && { mine }) });
      const goal = edit.stage ? stageOf(edit.stage) : stage;
      stage.tasks.splice(at, 1);
      goal.tasks.splice(edit.at ?? (goal === stage ? at : goal.tasks.length), 0, next);
    } else if (edit.do === "remove task") {
      const { stage, at, task } = find(edit.id);
      stage.tasks.splice(at, 1);
      undo.unshift({ do: "add task", stage: stage.id, task, at });
    } else if (edit.do === "set update") {
      const { task } = find(edit.id);
      const old = task.updates?.find((u) => u.id === edit.update.id);
      const rest = (task.updates ?? []).filter((u) => u !== old);
      if (rest.length >= MAX_UPDATES)
        throw new PlanError(`A task keeps ${MAX_UPDATES} updates at most.`);
      task.updates = [...rest, edit.update];
      undo.unshift(
        old
          ? { do: "set update", id: task.id, update: old }
          : { do: "remove update", id: task.id, update: edit.update.id },
      );
    } else if (edit.do === "remove update") {
      const { task } = find(edit.id);
      const old = task.updates?.find((u) => u.id === edit.update);
      if (!old) continue;
      task.updates = task.updates!.filter((u) => u !== old);
      if (!task.updates.length) delete task.updates;
      undo.unshift({ do: "set update", id: task.id, update: old });
    } else if (edit.do === "add stage") {
      if (plan.stages.some((s) => s.id === edit.id)) continue;
      if (plan.stages.length >= MAX_STAGES)
        throw new PlanError(`A plan has ${MAX_STAGES} parts at most.`);
      const tasks = (edit.stage?.tasks ?? []).map((t) => ({ ...t, done: t.done ?? false }));
      plan.stages.splice(edit.at ?? plan.stages.length, 0, {
        ...edit.stage,
        id: edit.id,
        name: edit.name,
        tasks,
      });
      undo.unshift({ do: "remove stage", id: edit.id });
    } else if (edit.do === "rename stage") {
      const stage = stageOf(edit.id);
      undo.unshift({ do: "rename stage", id: stage.id, name: stage.name });
      stage.name = edit.name;
    } else {
      const { id, name, ...stage } = stageOf(edit.id);
      if (plan.stages.length < 2) throw new PlanError("A plan keeps at least one part.");
      const at = plan.stages.findIndex((s) => s.id === id);
      plan.stages.splice(at, 1);
      undo.unshift({ do: "add stage", id, name, at, stage });
    }
  }
  return { after: plan, undo };
}
