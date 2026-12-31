import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useState } from "react";
import { currentStage, type Roadmap, type Stage, tasksOf } from "../../shared/roadmap.ts";
import { purposeText } from "../../shared/purpose.ts";
import type { Source } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { OnboardingChecklist } from "@/components/ui/onboarding-checklist";
import { ProgressRing } from "@/components/ui/progress-ring";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export const doneShare = (roadmap: Roadmap) => {
  const tasks = tasksOf(roadmap);
  return Math.round((tasks.filter((t) => t.done).length / tasks.length) * 100);
};

type Props = {
  roadmap: Roadmap;
  sources: Source[];
  onTick: (task: string, done: boolean) => void;
  onSource: (source: Source) => void;
  /** Missing while an answer is on its way. */
  onAsk?: (question: string) => void;
};

/** The stage the user is at is open. The others wait as one line each. */
export function RoadmapStages({ roadmap, sources, onTick, onSource, onAsk }: Props) {
  // Until the user opens or closes a stage, the open one follows their progress.
  const [picked, setPicked] = useState<number | "none" | null>(null);
  const current = currentStage(roadmap);
  const open = picked ?? (current ? roadmap.stages.indexOf(current) : "none");
  return (
    <section aria-label="Roadmap" className="flex flex-col gap-3">
      <h3 className="text-[20px] leading-6 font-medium">{roadmap.goal}</h3>
      <ol className="flex flex-col gap-2">
        {roadmap.stages.map((stage, i) => (
          <li key={i}>
            {i === open ? (
              <OpenStage
                stage={stage}
                sources={sources}
                onClose={() => setPicked("none")}
                onTick={(task, done) => {
                  // A finished stage makes way for the next one.
                  if (done && stage.tasks.every((t) => t.done || t.id === task)) setPicked(null);
                  onTick(task, done);
                }}
                onSource={onSource}
                onAsk={onAsk}
              />
            ) : (
              <ClosedStage stage={stage} here={stage === current} onOpen={() => setPicked(i)} />
            )}
          </li>
        ))}
      </ol>
      {!current && <p className="text-[16px]">You finished every stage.</p>}
    </section>
  );
}

function ClosedStage({ stage, here, onOpen }: { stage: Stage; here: boolean; onOpen: () => void }) {
  const done = stage.tasks.filter((t) => t.done).length;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-xl border border-line bg-raised px-4 py-3 text-left transition-colors outline-none hover:border-line-2 hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
    >
      <ProgressRing
        size="sm"
        value={done}
        max={stage.tasks.length}
        aria-label={`${done} of ${stage.tasks.length} done`}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] leading-5 font-medium">{stage.name}</span>
        <span className={`mt-0.5 block text-[14px] leading-5 ${here ? "text-info" : "text-fg-2"}`}>
          {here ? "You are here" : stage.result}
        </span>
      </span>
      <CaretDownIcon size={16} className="shrink-0 text-fg-3" aria-hidden />
    </button>
  );
}

function OpenStage({
  stage,
  sources,
  onClose,
  onTick,
  onSource,
  onAsk,
}: { stage: Stage; onClose: () => void } & Omit<Props, "roadmap">) {
  return (
    <div className="flex flex-col gap-2">
      <OnboardingChecklist
        title={stage.name}
        completeTitle={stage.name}
        dismissLabel={`Close ${stage.name}`}
        open
        onOpenChange={onClose}
        className="max-w-none! [&_h2]:text-[17px]! [&_header_p]:text-[14px]! [&_p]:text-[15px]! [&_h3_button_span]:text-[15px]!"
        completed={stage.tasks.filter((t) => t.done).map((t) => t.id)}
        onCompletedChange={(ids) => {
          const changed = stage.tasks.find((t) => t.done !== ids.includes(t.id));
          if (changed) onTick(changed.id, !changed.done);
        }}
        tasks={stage.tasks.map((task) => {
          const source = sources.find((s) => s.id === task.sourceId);
          return {
            id: task.id,
            title: task.title,
            description: (
              <>
                {task.how}
                {task.purpose && (
                  <span className="mt-2 block whitespace-pre-line">
                    {purposeText(task.purpose)}
                  </span>
                )}
              </>
            ),
            minutes: task.minutes,
            action: (
              <>
                {source && <Button onClick={() => onSource(source)}>Open source</Button>}
                {onAsk && (
                  <Button onClick={() => onAsk(`Help me with this task: ${task.title}`)}>
                    Help me with this
                  </Button>
                )}
              </>
            ),
          };
        })}
      />
      <p className="px-4 text-[14px] leading-5 text-fg-2">After this: {stage.result}</p>
    </div>
  );
}

export function RoadmapPanel({
  open,
  onOpenChange,
  onChangeIt,
  ...stages
}: Props & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChangeIt: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={520} maxWidth={760} resizable>
        <SheetHeader>
          <SheetTitle>Roadmap</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-4 pb-6">
            <RoadmapStages {...stages} />
            <Button className="self-start" onClick={onChangeIt}>
              Ask to change it
            </Button>
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
