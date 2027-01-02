import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { PathIcon } from "@phosphor-icons/react/dist/csr/Path";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState } from "react";
import {
  basisOf,
  comingUp,
  currentStage,
  daysUntil,
  doneShare,
  MAX_GOAL,
  MAX_STAGES,
  type Plan,
  type PlanEdit,
  type Stage,
  type Task,
  tasksOf,
} from "../../shared/plans.ts";
import { purposeText } from "../../shared/purpose.ts";
import { dayText } from "../../shared/tables.ts";
import { KEEP_DELETED_DAYS, MAX_PASSAGE, type Source, type Subject } from "../../shared/types.ts";
import { ResultBadge, type Reviewed, TaskReviews } from "./review.tsx";
import { AskAboutButton } from "./subjects.tsx";
import { Field } from "./tables.tsx";
import { TaskHistory, workedText } from "./task-history.tsx";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import {
  ExpandableCard,
  ExpandableCardContent,
  ExpandableCardGroup,
  ExpandableCardTrigger,
} from "@/components/ui/expandable-card";
import { Input } from "@/components/ui/input";
import { ChecklistRows } from "@/components/ui/onboarding-checklist";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ProgressRing } from "@/components/ui/progress-ring";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";

export type PlanActions = {
  sources: Source[];
  reviews: Map<string, Reviewed[]>;
  /** Today, such as 2027-01-31. */
  today: string;
  /** An answer is on its way, and it may still change the plan. */
  busy: boolean;
  onReview: (title: string) => void;
  onTick: (task: string, done: boolean) => void;
  /** Shows the change at once. `said` is what the message with Undo says. */
  onEdit: (plan: Plan, edits: PlanEdit[], said: string) => void;
  onSource: (source: Source) => void;
  onAsk: (question: string) => void;
  onSettle: (plan: Plan, use: "new" | "old") => void;
  onDelete: (plan: Plan) => void;
  /** Writes into the prompt box. The user sends it. */
  onChangeIt: (plan: Plan) => void;
};
type OfPlan = PlanActions & { plan: Plan };

const newId = () => crypto.randomUUID().slice(0, 8);

/** Today where the user is, such as 2027-01-31. */
export const todayHere = () => new Date().toLocaleDateString("en-CA");

/** What the button at the top says. What needs the user comes first. */
export function plansText(plans: Plan[], today: string): string {
  if (plans.some((p) => p.draft)) return "draft";
  const soon = comingUp(plans, today);
  const late = soon.filter((t) => t.days < 0).length;
  if (late) return `${late} late`;
  const now = soon.filter((t) => t.days === 0).length;
  if (now) return `${now} today`;
  return plans.length === 1 ? `${doneShare(plans[0]!)}%` : String(plans.length);
}

function whenText(
  day: string,
  today: string,
): { text: string; tone: "danger" | "warning" | "neutral" } {
  const days = daysUntil(day, today);
  if (days < 0) return { text: `Late, was ${dayText(day)}`, tone: "danger" };
  if (days === 0) return { text: "Today", tone: "warning" };
  if (days === 1) return { text: "Tomorrow", tone: "warning" };
  return { text: dayText(day), tone: days < 8 ? "warning" : "neutral" };
}

/** The stage the user is at is open. The others wait as closed cards. */
export function PlanStages({ plan, ...actions }: OfPlan) {
  // The stage the user is at is open, until they open or close stages themselves.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const current = currentStage(plan);
  return (
    <section aria-label={`Plan: ${plan.goal}`} className="flex min-w-0 flex-col gap-3">
      <h3 className="text-[20px] leading-6 font-medium break-words [overflow-wrap:anywhere]">
        {plan.goal}
      </h3>
      {plan.draft && <Draft plan={plan} {...actions} />}
      <ExpandableCardGroup single={false}>
        {plan.stages.map((stage) =>
          stage.name ? (
            <StageCard
              key={stage.id}
              plan={plan}
              stage={stage}
              here={stage === current}
              open={toggled[stage.id] ?? (stage === current || !stage.tasks.length)}
              onOpenChange={(open) => setToggled({ ...toggled, [stage.id]: open })}
              {...actions}
              onTick={(task, done) => {
                // A finished stage makes way for the next one.
                if (done && stage.tasks.every((t) => t.done || t.id === task)) setToggled({});
                actions.onTick(task, done);
              }}
            />
          ) : (
            <div key={stage.id} className="rounded-xl border border-line-2 bg-raised">
              <Tasks plan={plan} stage={stage} {...actions} />
            </div>
          ),
        )}
      </ExpandableCardGroup>
      {!current && !!tasksOf(plan).length && (
        <p className="text-[16px]">
          {plan.learning ? "You finished every stage." : "Everything is done."}
        </p>
      )}
    </section>
  );
}

function Draft({ plan, busy, onSettle, onChangeIt, onDelete }: OfPlan) {
  const read = basisOf(plan).length;
  const warns = plan.learning && !read;
  return (
    <Callout tone={warns ? "warning" : "info"} title="This is a draft">
      <p>
        {read
          ? `Built from ${read} ${read === 1 ? "source" : "sources"} you can open below each stage.`
          : warns
            ? "Nothing in it was checked against a real course or teacher."
            : "Look it over. You can change every task, now or later."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={() => onSettle(plan, "new")}>
          Use this plan
        </Button>
        <Button disabled={busy} onClick={() => onChangeIt(plan)}>
          Ask to change it
        </Button>
        {plan.draft?.old ? (
          <Button disabled={busy} onClick={() => onSettle(plan, "old")}>
            Keep my old one
          </Button>
        ) : (
          <Button disabled={busy} onClick={() => onDelete(plan)}>
            Delete it
          </Button>
        )}
      </div>
    </Callout>
  );
}

/** What a stage builds on. A beginner cannot judge this, so in a plan for learning a guess is always marked as one. */
function Basis({
  plan,
  stage,
  sources,
  onSource,
}: { plan: Plan; stage: Stage } & Pick<PlanActions, "sources" | "onSource">) {
  const found = sources.filter((s) => stage.sourceIds?.includes(s.id));
  return (
    <div className="flex flex-col gap-2 px-4 pt-4 text-[14px] leading-5 break-words [overflow-wrap:anywhere] text-fg-2">
      {stage.result && <p>After this: {stage.result}</p>}
      {stage.choice && (
        <p>
          {plan.learning ? "Teachers differ" : "Sources differ"}: {stage.choice}
        </p>
      )}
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
        plan.learning && (
          <p>
            <Badge tone="warning">My guess</Badge> No source was read for this stage.
          </p>
        )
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
  ...rest
}: {
  stage: Stage;
  here: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
} & OfPlan) {
  const done = stage.tasks.filter((t) => t.done).length;
  const minutes = stage.tasks.reduce((sum, t) => sum + (t.done ? 0 : (t.minutes ?? 0)), 0);
  const count = stage.tasks.length ? `${done} of ${stage.tasks.length} done` : "No tasks yet";
  const explained = rest.plan.learning || stage.result || stage.choice || !!stage.sourceIds?.length;
  const progress = `${count}${minutes ? ` · about ${minutes} min left` : ""}`;
  return (
    <ExpandableCard open={open} onOpenChange={onOpenChange}>
      <ExpandableCardTrigger>
        <ProgressRing size="sm" value={done} max={stage.tasks.length || 1} aria-label={count} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-[16px] leading-5 font-medium [overflow-wrap:anywhere]">
            {stage.name}
            {rest.plan.learning && !stage.sourceIds?.length && (
              <Badge tone="warning">My guess</Badge>
            )}
          </span>
          <span
            className={`mt-0.5 block text-[14px] leading-5 [overflow-wrap:anywhere] ${here && !open ? "text-info" : "text-fg-2"}`}
          >
            {open ? progress : here ? "You are here" : (stage.result ?? progress)}
          </span>
        </span>
      </ExpandableCardTrigger>
      <ExpandableCardContent className={explained ? "px-0!" : "p-0!"}>
        <div className={`border-t border-line ${explained ? "border-b" : ""}`}>
          <Tasks stage={stage} {...rest} />
        </div>
        {explained && (
          <Basis plan={rest.plan} stage={stage} sources={rest.sources} onSource={rest.onSource} />
        )}
      </ExpandableCardContent>
    </ExpandableCard>
  );
}

function Tasks({ plan, stage, ...actions }: { stage: Stage } & OfPlan) {
  const { sources, reviews, today, onReview, onTick, onEdit, onSource, onAsk } = actions;
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState(false);
  return (
    <>
      <ChecklistRows
        completed={stage.tasks.filter((t) => t.done).map((t) => t.id)}
        onCompletedChange={(ids) => {
          const changed = stage.tasks.find((t) => t.done !== ids.includes(t.id));
          if (changed) onTick(changed.id, !changed.done);
        }}
        tasks={stage.tasks.map((task) => {
          const source = sources.find((s) => s.id === task.sourceId);
          const seen = reviews.get(task.id);
          const when = !task.done && task.day && whenText(task.day, today);
          if (editing === task.id && !task.done)
            return {
              id: task.id,
              title: task.title,
              details: (
                <TaskForm
                  plan={plan}
                  stage={stage}
                  task={task}
                  onClose={() => setEditing(null)}
                  onEdit={onEdit}
                />
              ),
            };
          return {
            id: task.id,
            title: task.title,
            description: (task.how || task.purpose || task.wait || when) && (
              <span className="[overflow-wrap:anywhere]">
                {!task.done && (task.wait || when) && (
                  <span className="mb-1 block text-[14px]">
                    {[when && when.text, task.wait && `Waits until ${task.wait}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
                {task.how && <span className="text-fg">{task.how}</span>}
                {task.purpose && (
                  <span className="mt-2 block whitespace-pre-line">
                    {purposeText(task.purpose)}
                  </span>
                )}
              </span>
            ),
            note: workedText(task, seen ?? []),
            details: (
              <>
                <TaskHistory
                  task={task}
                  reviews={seen ?? []}
                  today={today}
                  onEdit={(edits, said) => onEdit(plan, edits, said)}
                />
                {seen && <TaskReviews reviews={seen} />}
                {task.done && (
                  <Button
                    className="mt-2 self-start"
                    leadingIcon={<TrashIcon size={16} />}
                    onClick={() =>
                      onEdit(plan, [{ do: "remove task", id: task.id }], `Deleted ${task.title}`)
                    }
                  >
                    Delete task
                  </Button>
                )}
              </>
            ),
            tag: seen ? (
              <ResultBadge result={seen.at(-1)!.card.result} />
            ) : when ? (
              <Badge tone={when.tone}>{when.tone === "danger" ? "Late" : when.text}</Badge>
            ) : (
              task.wait && <Badge>Waits</Badge>
            ),
            minutes: task.minutes,
            action: (
              <>
                {plan.learning && (
                  <Button onClick={() => onReview(task.title)}>
                    {seen ? "Review again" : "Review my work"}
                  </Button>
                )}
                {source && <Button onClick={() => onSource(source)}>Open source</Button>}
                <Button onClick={() => onAsk(`Help me with this task: ${task.title}`)}>
                  Help me with this
                </Button>
                {plan.learning && (
                  <Button onClick={() => onAsk(`I'm stuck on this task: ${task.title}`)}>
                    I'm stuck
                  </Button>
                )}
                <Button
                  leadingIcon={<PencilSimpleIcon size={16} />}
                  onClick={() => setEditing(task.id)}
                >
                  Change
                </Button>
              </>
            ),
          };
        })}
      />
      <div className={`px-4 py-3 ${stage.tasks.length ? "border-t border-line" : ""}`}>
        {adding ? (
          <NameForm
            label="New task"
            max={140}
            save="Add"
            onClose={() => setAdding(false)}
            onSave={(title) =>
              onEdit(
                plan,
                [{ do: "add task", stage: stage.id, task: { id: newId(), title } }],
                "Task added",
              )
            }
          />
        ) : naming ? (
          <NameForm
            label="Name of this part"
            max={40}
            start={stage.name}
            save="Rename"
            onClose={() => setNaming(false)}
            onSave={(name) => {
              onEdit(plan, [{ do: "rename stage", id: stage.id, name }], "Renamed");
              setNaming(false);
            }}
            onDelete={
              plan.stages.length > 1
                ? () =>
                    onEdit(
                      plan,
                      [{ do: "remove stage", id: stage.id }],
                      `Deleted ${stage.name || "the part"}`,
                    )
                : undefined
            }
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button leadingIcon={<PlusIcon size={16} />} onClick={() => setAdding(true)}>
              Add a task
            </Button>
            {stage.name && <Button onClick={() => setNaming(true)}>Change this part</Button>}
          </div>
        )}
      </div>
    </>
  );
}

/** One line to name something. It stays open after adding, for the next one. */
function NameForm({
  label,
  max,
  start = "",
  save,
  onSave,
  onClose,
  onDelete,
}: {
  label: string;
  max: number;
  start?: string;
  save: string;
  onSave: (name: string) => void;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(start);
  return (
    <form
      className="flex min-w-0 flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSave(name.trim());
        setName("");
      }}
    >
      <Field label={label}>
        <Input autoFocus aria-label={label} value={name} onValueChange={setName} maxLength={max} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          {save}
        </Button>
        <Button onClick={onClose}>{save === "Add" ? "Done" : "Cancel"}</Button>
        {onDelete && (
          <Button leadingIcon={<TrashIcon size={16} />} onClick={onDelete}>
            Delete
          </Button>
        )}
      </div>
    </form>
  );
}

function TaskForm({
  plan,
  stage,
  task,
  onEdit,
  onClose,
}: {
  plan: Plan;
  stage: Stage;
  task: Task;
  onEdit: PlanActions["onEdit"];
  onClose: () => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [how, setHow] = useState(task.how ?? "");
  const [day, setDay] = useState(task.day ?? "");
  const [wait, setWait] = useState(task.wait ?? "");
  const at = plan.stages.indexOf(stage);
  const moveTo = (to: Stage | undefined, name: string) =>
    to && (
      <Button
        onClick={() => {
          onEdit(
            plan,
            [{ do: "set task", id: task.id, task: {}, stage: to.id }],
            `Moved to ${to.name}`,
          );
          onClose();
        }}
      >
        {name}
      </Button>
    );
  return (
    <form
      aria-label={`Change ${task.title}`}
      className="flex min-w-0 flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        const next = { title: title.trim(), how: how.trim(), day, wait: wait.trim() };
        const changed = Object.fromEntries(
          Object.entries(next).filter(([key, v]) => v !== (task[key as keyof Task] ?? "")),
        );
        if (Object.keys(changed).length)
          onEdit(plan, [{ do: "set task", id: task.id, task: changed }], "Task changed");
        onClose();
      }}
    >
      <Field label="Task">
        <Input autoFocus aria-label="Task" value={title} onValueChange={setTitle} maxLength={140} />
      </Field>
      <Field label="How, if it helps">
        <Textarea
          aria-label="How, if it helps"
          minRows={1}
          maxLength={600}
          value={how}
          onValueChange={setHow}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Day it has to be done">
          <Input
            aria-label="Day it has to be done"
            type="date"
            value={day}
            onValueChange={setDay}
          />
        </Field>
        <Field label="Waits until">
          <Input
            aria-label="Waits until"
            placeholder="the owner answers"
            value={wait}
            onValueChange={setWait}
            maxLength={80}
          />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!title.trim()}>
          Save
        </Button>
        <Button onClick={onClose}>Cancel</Button>
        {moveTo(plan.stages[at - 1], "Move to the part before")}
        {moveTo(plan.stages[at + 1], "Move to the next part")}
        <Button
          leadingIcon={<TrashIcon size={16} />}
          onClick={() =>
            onEdit(plan, [{ do: "remove task", id: task.id }], `Deleted ${task.title}`)
          }
        >
          Delete
        </Button>
      </div>
    </form>
  );
}

const subjectOf = (plan: Plan): Subject => ({
  kind: "text",
  title: `Plan: ${plan.goal}`,
  sourceId: null,
  picture: null,
  text: `The plan "${plan.goal}", id ${plan.id}, ${doneShare(plan)}% done. Read it with read_plan.`.slice(
    0,
    MAX_PASSAGE,
  ),
});

/** `shown` is the id of a plan, or "all" for the list. */
export function PlansPanel({
  plans,
  deleted,
  shown,
  onShow,
  onNew,
  onRestore,
  onSuggest,
  ...actions
}: PlanActions & {
  plans: Plan[];
  deleted: Pick<Plan, "id" | "goal">[];
  shown: string | null;
  onShow: (id: string | null) => void;
  onNew: (goal: string) => Promise<string>;
  onRestore: (plan: Pick<Plan, "id">) => void;
  onSuggest: () => void;
}) {
  // Keeps its content while it slides away.
  const [last, setLast] = useState(shown);
  if (shown && shown !== last) setLast(shown);
  const plan = plans.find((p) => p.id === last);
  return (
    <Sheet open={!!shown} onOpenChange={(open) => !open && onShow(null)}>
      <SheetContent defaultWidth={560} maxWidth={800} resizable>
        <SheetHeader>
          <SheetTitle>{plan?.learning ? "Roadmap" : plan ? "Plan" : "Plans"}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {plan ? (
            <OnePlan key={plan.id} plan={plan} onBack={() => onShow("all")} {...actions} />
          ) : (
            <AllPlans
              {...{ plans, deleted, onShow, onNew, onRestore, onSuggest }}
              today={actions.today}
              onEdit={actions.onEdit}
            />
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function OnePlan({ onBack, ...props }: OfPlan & { onBack: () => void }) {
  const { plan, onEdit, onDelete } = props;
  const [changing, setChanging] = useState(false);
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-4 pb-8">
      <div className="flex flex-wrap items-center gap-2">
        <Button leadingIcon={<ArrowLeftIcon size={16} />} onClick={onBack}>
          All plans
        </Button>
        <AskAboutButton label="Ask about it" subjects={[subjectOf(plan)]} />
        <Button
          leadingIcon={<PencilSimpleIcon size={16} />}
          aria-expanded={changing}
          onClick={() => setChanging(!changing)}
        >
          Rename or delete
        </Button>
        {!plan.draft && (
          <Button disabled={props.busy} onClick={() => props.onChangeIt(plan)}>
            Ask to change it
          </Button>
        )}
      </div>
      {changing && (
        <NameForm
          label="Name of the plan"
          max={MAX_GOAL}
          start={plan.goal}
          save="Rename"
          onClose={() => setChanging(false)}
          onSave={(goal) => {
            onEdit(plan, [{ do: "rename", goal }], "Renamed");
            setChanging(false);
          }}
          onDelete={() => onDelete(plan)}
        />
      )}
      <PlanStages {...props} />
      {adding ? (
        <NameForm
          label="Name of the new part"
          max={40}
          save="Add"
          onClose={() => setAdding(false)}
          onSave={(name) => {
            // A plain list needs a name for its first part before there can be a second one.
            const first = plan.stages.find((s) => !s.name);
            onEdit(
              plan,
              [
                ...(first ? [{ do: "rename stage" as const, id: first.id, name: "To do" }] : []),
                { do: "add stage", id: newId(), name },
              ],
              "Part added",
            );
            setAdding(false);
          }}
        />
      ) : (
        plan.stages.length < MAX_STAGES && (
          <Button
            className="self-start"
            leadingIcon={<PlusIcon size={16} />}
            onClick={() => setAdding(true)}
          >
            Add a part
          </Button>
        )
      )}
    </div>
  );
}

function AllPlans({
  plans,
  deleted,
  today,
  onShow,
  onNew,
  onRestore,
  onSuggest,
  onEdit,
}: {
  plans: Plan[];
  deleted: Pick<Plan, "id" | "goal">[];
  today: string;
  onShow: (id: string) => void;
  onNew: (goal: string) => Promise<string>;
  onRestore: (plan: Pick<Plan, "id">) => void;
  onSuggest: () => void;
  onEdit: PlanActions["onEdit"];
}) {
  const [making, setMaking] = useState(false);
  const soon = comingUp(plans, today);
  return (
    <div className="flex min-w-0 flex-col gap-6 pb-8">
      {making ? (
        <div className="rounded-xl border border-line-2 bg-raised p-4">
          <NameForm
            label="What do you want to reach?"
            max={MAX_GOAL}
            save="Make it"
            onClose={() => setMaking(false)}
            onSave={(goal) => void onNew(goal).then(onShow, () => {})}
          />
        </div>
      ) : plans.length ? (
        <div className="flex flex-wrap gap-2">
          <Button leadingIcon={<PlusIcon size={16} />} onClick={() => setMaking(true)}>
            New plan
          </Button>
          <Button onClick={onSuggest}>Ask the agent for one</Button>
        </div>
      ) : (
        <EmptyState
          variant="first-use"
          icon={<PathIcon size={20} />}
          heading="No plans yet"
          description="Steps to something you want to reach, such as learning a skill, a trip or a job search. You and the agent keep it up to date."
        >
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={onSuggest}>
              Ask the agent for one
            </Button>
            <Button onClick={() => setMaking(true)}>Start an empty one</Button>
          </div>
        </EmptyState>
      )}
      {!!soon.length && (
        <section aria-label="Coming up" className="flex min-w-0 flex-col gap-1">
          <h3 className="text-[15px] font-medium">Coming up</h3>
          <ul className="flex flex-col divide-y divide-line">
            {soon.map(({ plan, task }) => {
              const when = whenText(task.day!, today);
              return (
                <li key={task.id} className="flex items-start gap-3 py-2.5">
                  <span className="pt-0.5">
                    <Checkbox
                      aria-label={`Done: ${task.title}`}
                      checked={false}
                      onCheckedChange={() =>
                        onEdit(
                          plan,
                          [{ do: "set task", id: task.id, task: { done: true } }],
                          `Done: ${task.title}`,
                        )
                      }
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 [overflow-wrap:anywhere]">
                    <span className="text-[16px] leading-6">{task.title}</span>
                    <span className="text-[14px] leading-5 text-fg-2">
                      <span
                        className={
                          when.tone === "danger"
                            ? "text-danger"
                            : when.tone === "warning"
                              ? "text-warning"
                              : ""
                        }
                      >
                        {when.text}
                      </span>
                      {task.wait && ` · waits until ${task.wait}`}
                      {` · ${plan.goal}`}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {!!plans.length && (
        <ul className="flex flex-col gap-2">
          {plans.map((plan) => {
            const tasks = tasksOf(plan);
            return (
              <li key={plan.id}>
                <button
                  type="button"
                  onClick={() => onShow(plan.id)}
                  className="flex w-full min-w-0 flex-col gap-2 rounded-xl border border-line-2 bg-raised p-4 text-left outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-[16px] leading-5 font-medium [overflow-wrap:anywhere]">
                      {plan.goal}
                    </span>
                    {plan.draft && <Badge tone="warning">Draft</Badge>}
                  </span>
                  <ProgressBar
                    aria-label={`${plan.goal}, done`}
                    value={doneShare(plan)}
                    size="sm"
                  />
                  <span className="text-[14px] leading-5 text-fg-2">
                    {tasks.length
                      ? `${tasks.filter((t) => t.done).length} of ${tasks.length} done`
                      : "No tasks yet"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!!deleted.length && (
        <section className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="text-[15px] font-medium">Recently deleted</h3>
          <p className="text-[14px] text-fg-2">{`Gone for good after ${KEEP_DELETED_DAYS} days.`}</p>
          <ul>
            {deleted.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-[15px]">{p.goal}</span>
                <Button aria-label={`Restore ${p.goal}`} onClick={() => onRestore(p)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
