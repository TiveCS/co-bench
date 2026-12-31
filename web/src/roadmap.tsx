import { useState } from "react";
import { basisOf, currentStage, type Roadmap, type Stage, tasksOf } from "../../shared/roadmap.ts";
import { purposeText } from "../../shared/purpose.ts";
import type { Source } from "../../shared/types.ts";
import { ResultBadge, type Reviewed, TaskReviews } from "./review.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import {
  ExpandableCard,
  ExpandableCardContent,
  ExpandableCardGroup,
  ExpandableCardTrigger,
} from "@/components/ui/expandable-card";
import { ChecklistRows } from "@/components/ui/onboarding-checklist";
import { ProgressRing } from "@/components/ui/progress-ring";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export const doneShare = (roadmap: Roadmap) => {
  const tasks = tasksOf(roadmap);
  return Math.round((tasks.filter((t) => t.done).length / tasks.length) * 100);
};

type Props = {
  roadmap: Roadmap;
  sources: Source[];
  reviews: Map<string, Reviewed[]>;
  onReview: (title: string) => void;
  onTick: (task: string, done: boolean) => void;
  onSource: (source: Source) => void;
  /** An answer is on its way, and it may still change the roadmap. */
  busy: boolean;
  onAsk: (question: string) => void;
  onSettle: (use: "new" | "old") => void;
  onChangeIt: () => void;
};

/** The stage the user is at is open. The others wait as closed cards. */
export function RoadmapStages({
  roadmap,
  sources,
  reviews,
  onReview,
  onTick,
  onSource,
  busy,
  onAsk,
  onSettle,
  onChangeIt,
}: Props) {
  // The stage the user is at is open, until they open or close stages themselves.
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
  const current = currentStage(roadmap);
  return (
    <section aria-label="Roadmap" className="flex flex-col gap-3">
      <h3 className="text-[20px] leading-6 font-medium">{roadmap.goal}</h3>
      {roadmap.draft && <Draft {...{ roadmap, busy, onSettle, onChangeIt }} />}
      <ExpandableCardGroup single={false}>
        {roadmap.stages.map((stage, i) => (
          <StageCard
            key={i}
            stage={stage}
            here={stage === current}
            open={toggled[i] ?? stage === current}
            onOpenChange={(open) => setToggled({ ...toggled, [i]: open })}
            sources={sources}
            reviews={reviews}
            onReview={onReview}
            onTick={(task, done) => {
              // A finished stage makes way for the next one.
              if (done && stage.tasks.every((t) => t.done || t.id === task)) setToggled({});
              onTick(task, done);
            }}
            onSource={onSource}
            onAsk={onAsk}
          />
        ))}
      </ExpandableCardGroup>
      {!current && <p className="text-[16px]">You finished every stage.</p>}
    </section>
  );
}

function Draft({
  roadmap,
  busy,
  onSettle,
  onChangeIt,
}: Pick<Props, "roadmap" | "busy" | "onSettle" | "onChangeIt">) {
  const read = basisOf(roadmap).length;
  return (
    <Callout tone={read ? "info" : "warning"} title="This is a draft">
      <p>
        {read
          ? `Built from ${read} sources you can open below each stage.`
          : "Nothing in it was checked against a real course or teacher."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => onSettle("new")}>
          Use this roadmap
        </Button>
        <Button disabled={busy} onClick={onChangeIt}>
          Ask to change it
        </Button>
        {roadmap.draft?.old && (
          <Button variant="ghost" disabled={busy} onClick={() => onSettle("old")}>
            Keep my old one
          </Button>
        )}
      </div>
    </Callout>
  );
}

/** What a stage builds on. A beginner cannot judge this, so a guess is always marked as one. */
function Basis({
  stage,
  sources,
  onSource,
}: { stage: Stage } & Pick<Props, "sources" | "onSource">) {
  const found = sources.filter((s) => stage.sourceIds?.includes(s.id));
  return (
    <div className="flex flex-col gap-2 px-4 pt-4 text-[14px] leading-5 text-fg-2">
      <p>After this: {stage.result}</p>
      {stage.choice && <p>Teachers differ: {stage.choice}</p>}
      {stage.sourceIds?.length ? (
        found.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>Based on</span>
            {found.map((s) => (
              <Button key={s.id} className="max-w-full" onClick={() => onSource(s)}>
                <span className="truncate">{s.title}</span>
              </Button>
            ))}
          </div>
        ) : (
          <p>The sources for this stage are no longer in your library.</p>
        )
      ) : (
        <p>
          <Badge tone="warning">My guess</Badge> No source was read for this stage.
        </p>
      )}
    </div>
  );
}

/** The whole top of the card opens and closes it. */
function StageCard({
  stage,
  here,
  open,
  onOpenChange,
  sources,
  reviews,
  onReview,
  onTick,
  onSource,
  onAsk,
}: {
  stage: Stage;
  here: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
} & Pick<Props, "sources" | "reviews" | "onReview" | "onTick" | "onSource" | "onAsk">) {
  const done = stage.tasks.filter((t) => t.done).length;
  const minutes = stage.tasks.reduce((sum, t) => sum + (t.done ? 0 : (t.minutes ?? 0)), 0);
  const progress = `${done} of ${stage.tasks.length} done${minutes ? ` · about ${minutes} min left` : ""}`;
  return (
    <ExpandableCard open={open} onOpenChange={onOpenChange}>
      <ExpandableCardTrigger>
        <ProgressRing
          size="sm"
          value={done}
          max={stage.tasks.length}
          aria-label={`${done} of ${stage.tasks.length} done`}
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-[16px] leading-5 font-medium">
            {stage.name}
            {!stage.sourceIds?.length && <Badge tone="warning">My guess</Badge>}
          </span>
          <span
            className={`mt-0.5 block text-[14px] leading-5 ${here && !open ? "text-info" : "text-fg-2"}`}
          >
            {open ? progress : here ? "You are here" : stage.result}
          </span>
        </span>
      </ExpandableCardTrigger>
      <ExpandableCardContent className="px-0!">
        <div className="border-y border-line">
          <ChecklistRows
            completed={stage.tasks.filter((t) => t.done).map((t) => t.id)}
            onCompletedChange={(ids) => {
              const changed = stage.tasks.find((t) => t.done !== ids.includes(t.id));
              if (changed) onTick(changed.id, !changed.done);
            }}
            tasks={stage.tasks.map((task) => {
              const source = sources.find((s) => s.id === task.sourceId);
              const seen = reviews.get(task.id);
              return {
                id: task.id,
                title: task.title,
                description: (
                  <>
                    <span className="text-fg">{task.how}</span>
                    {task.purpose && (
                      <span className="mt-2 block whitespace-pre-line">
                        {purposeText(task.purpose)}
                      </span>
                    )}
                  </>
                ),
                details: seen && <TaskReviews reviews={seen} />,
                tag: seen && <ResultBadge result={seen.at(-1)!.card.result} />,
                minutes: task.minutes,
                action: (
                  <>
                    <Button onClick={() => onReview(task.title)}>
                      {seen ? "Review again" : "Review my work"}
                    </Button>
                    {source && <Button onClick={() => onSource(source)}>Open source</Button>}
                    <Button onClick={() => onAsk(`Help me with this task: ${task.title}`)}>
                      Help me with this
                    </Button>
                    <Button onClick={() => onAsk(`I'm stuck on this task: ${task.title}`)}>
                      I'm stuck
                    </Button>
                  </>
                ),
              };
            })}
          />
        </div>
        <Basis stage={stage} sources={sources} onSource={onSource} />
      </ExpandableCardContent>
    </ExpandableCard>
  );
}

export function RoadmapPanel({
  open,
  onOpenChange,
  ...stages
}: Props & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
            {!stages.roadmap.draft && (
              <Button className="self-start" onClick={stages.onChangeIt}>
                Ask to change it
              </Button>
            )}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
