import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { TaskStep, TaskSteps } from "@/components/ui/task-steps";
import type { Step } from "../../shared/types.ts";
import { skillTitle } from "./skills.tsx";
import { STEP } from "./steps.ts";

const detailOf = ({ kind, detail }: Step) => (kind === "skill" ? skillTitle(detail) : detail);

/** Five pages opened in a row are one step with five lines. */
const grouped = (steps: Step[]) => {
  const groups: { kind: Step["kind"]; details: string[] }[] = [];
  for (const step of steps) {
    const last = groups.at(-1);
    const group = last?.kind === step.kind ? last : { kind: step.kind, details: [] };
    if (group !== last) groups.push(group);
    const detail = detailOf(step);
    if (detail && group.details.at(-1) !== detail) group.details.push(detail);
  }
  return groups;
};

const nowText = (step: Step) => [STEP[step.kind], detailOf(step)].filter(Boolean).join(": ");

/** Everything the agent or a worker did, folded into one line. */
export function StepsTaken({
  steps,
  took,
  running = false,
  counted = !running,
}: {
  steps: Step[];
  took?: string | null;
  running?: boolean;
  /** Say how many, where the step of now is told already. */
  counted?: boolean;
}) {
  const last = steps.at(-1);
  if (!last) return null;
  const count = steps.length === 1 ? "1 step" : `${steps.length} steps`;
  const groups = grouped(steps);
  return (
    <Collapsible>
      <CollapsibleTrigger variant="inline" className="max-w-full text-[14px]">
        {counted ? [count, took].filter(Boolean).join(", ") : nowText(last)}
      </CollapsibleTrigger>
      <CollapsiblePanel contentClassName="pt-2">
        <TaskSteps aria-label="What was done">
          {groups.map(({ kind, details }, i) => (
            <TaskStep
              key={i}
              status={running && i === groups.length - 1 ? "active" : "done"}
              label={STEP[kind]}
              description={
                details.length ? (
                  <span className="flex flex-col gap-0.5 text-[14px] leading-5 whitespace-normal text-fg-2">
                    {details.map((d, n) => (
                      <span key={n} className="break-words">
                        {d}
                      </span>
                    ))}
                  </span>
                ) : undefined
              }
            />
          ))}
        </TaskSteps>
      </CollapsiblePanel>
    </Collapsible>
  );
}
