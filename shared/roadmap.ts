import { z } from "zod";
import { PurposeInput } from "./purpose.ts";

// One roadmap per space: stages in order, each with small tasks the user ticks off.

const TaskInput = z.object({
  id: z.string().optional().describe("Give the id of a task that stays, so its tick is kept"),
  title: z
    .string()
    .min(1)
    .max(80)
    .describe("One action, such as: Draw 20 boxes from different sides"),
  how: z
    .string()
    .min(1)
    .max(300)
    .describe(
      "How to do it and when it is good enough, in plain words. Good enough is judged only by what it trains",
    ),
  purpose: PurposeInput.optional().describe("Always set when the task is practice"),
  minutes: z.number().int().min(5).max(240),
  sourceId: z.string().optional().describe("A saved source to use for this task"),
});

export const RoadmapInput = {
  goal: z.string().min(1).max(80).describe("What the user will be able to do at the end"),
  stages: z
    .array(
      z.object({
        name: z.string().min(1).max(40),
        result: z.string().min(1).max(140).describe("What the user can do after this stage"),
        sourceIds: z
          .array(z.string())
          .max(4)
          .optional()
          .describe(
            "Saved sources that support this stage. Without any, the user sees it is a guess",
          ),
        choice: z
          .string()
          .max(240)
          .optional()
          .describe("Where teachers disagree about this stage, and why this way for this user"),
        tasks: z.array(TaskInput).min(1).max(8),
      }),
    )
    .min(2)
    .max(8),
};

export type RoadmapPlan = z.infer<z.ZodObject<typeof RoadmapInput>>;
export type Task = Omit<z.infer<typeof TaskInput>, "id"> & {
  id: string;
  done: boolean;
  /** Co-Bench asks only once whether the user is stuck here. */
  asked?: boolean;
};
export type Stage = Omit<RoadmapPlan["stages"][number], "tasks"> & { tasks: Task[] };
export type Roadmap = {
  goal: string;
  stages: Stage[];
  /** Set until the user accepts it. `old` is the accepted roadmap it would replace. */
  draft?: { old: Roadmap | null };
};

/** The next task, when nothing was ticked for a while. */
export type Stuck = { task: Task; days: number };
export const STUCK_DAYS = 7;

/** Every source the stages build on, once. */
export const basisOf = (roadmap: { stages: { sourceIds?: string[] }[] }) => [
  ...new Set(roadmap.stages.flatMap((s) => s.sourceIds ?? [])),
];

export const tasksOf = (roadmap: Roadmap) => roadmap.stages.flatMap((s) => s.tasks);

/** The first stage with something left to do, or null when all is done. */
export const currentStage = (roadmap: Roadmap) =>
  roadmap.stages.find((s) => s.tasks.some((t) => !t.done)) ?? null;

/** Turns the agent's plan into the roadmap. Tasks it names by id keep their tick. */
export function applyPlan(old: Roadmap | null, plan: RoadmapPlan, newId: () => string): Roadmap {
  const before = new Map(old && tasksOf(old).map((t) => [t.id, t]));
  return {
    goal: plan.goal,
    stages: plan.stages.map((stage) => ({
      ...stage,
      tasks: stage.tasks.map((task) => {
        const known = before.get(task.id ?? "");
        // The same id twice would tick two tasks at once.
        if (known) before.delete(known.id);
        return {
          ...task,
          id: known?.id ?? newId(),
          done: known?.done ?? false,
          asked: known?.asked,
        };
      }),
    })),
  };
}
