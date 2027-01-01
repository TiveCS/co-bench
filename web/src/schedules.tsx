import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { RepeatIcon } from "@phosphor-icons/react/dist/csr/Repeat";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useId, useState } from "react";
import {
  DAY_NAMES,
  MAX_BRIEF,
  MAX_TITLE,
  type Schedule,
  type ScheduleInput,
  type When,
  whenText,
} from "../../shared/schedule.ts";
import type { Worker } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { ChoiceChip, ChoiceChips } from "@/components/ui/choice-chips";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { STEP } from "./steps.ts";

export type ScheduleActions = {
  onRun: (schedule: Schedule) => void;
  onPause: (schedule: Schedule, paused: boolean) => void;
  onDelete: (schedule: Schedule) => void;
  /** Rejects with what is wrong, such as a time that has passed. Without a schedule it makes a new one. */
  onSave: (input: ScheduleInput, schedule?: Schedule) => Promise<void>;
};

const day = (iso: string) =>
  new Date(iso).toLocaleString("en", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    // The same clock as in "Every Monday at 19:00".
    hourCycle: "h23",
  });

type Running = {
  workers: Worker[];
  /** The schedule that the conversation answers now. */
  answering: string | null;
};

export function Schedules({
  schedules,
  workers,
  answering,
  ...actions
}: ScheduleActions & Running & { schedules: Schedule[] }) {
  if (!schedules.length) return null;
  return (
    <ul aria-label="Repeats" className="flex flex-col gap-2">
      {schedules.map((s) => (
        <li key={s.id}>
          <ScheduleRow
            schedule={s}
            answering={answering === s.id}
            worker={workers.find(
              (w) => w.schedule === s.id && (w.status === "running" || w.status === "waiting"),
            )}
            {...actions}
          />
        </li>
      ))}
    </ul>
  );
}

function stateOf({ paused, nextAt, waits }: Schedule, answering: boolean, worker?: Worker) {
  if (worker?.status === "waiting") return "Waits for a free worker";
  if (worker || answering) {
    const step = worker?.steps.at(-1);
    return `Runs now${worker ? `: ${step ? STEP[step.kind].toLowerCase() : "thinking"}` : ""}`;
  }
  const next = !nextAt
    ? paused
      ? "Paused"
      : ""
    : Date.parse(nextAt) < Date.now()
      ? "Waits."
      : `Next: ${day(nextAt)}`;
  return [waits && next && next !== "Waits." ? `${next}.` : next, waits].filter(Boolean).join(" ");
}

function ScheduleRow({
  schedule,
  worker,
  answering,
  onRun,
  onPause,
  onDelete,
  onSave,
}: ScheduleActions & { schedule: Schedule; worker?: Worker; answering: boolean }) {
  const [editing, setEditing] = useState(false);
  const { title, paused, when, background } = schedule;
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line-2 bg-raised p-3 ps-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-[15px] leading-5 font-medium break-words">{title}</p>
          <p className="text-[14px] leading-5 text-fg-2">
            {`${whenText(when)}${background ? ", in the background" : ", in the chat"}`}
          </p>
          <p className="text-[14px] leading-5 text-fg-2">{stateOf(schedule, answering, worker)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="sm"
            disabled={!!worker || answering}
            leadingIcon={<PlayIcon size={14} />}
            onClick={() => onRun(schedule)}
          >
            Run now
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger iconOnly aria-label={`More for ${title}`}>
              <DotsThreeIcon weight="bold" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem icon={<PencilSimpleIcon />} onClick={() => setEditing(true)}>
                Change
              </DropdownMenuItem>
              <DropdownMenuItem
                icon={paused ? <PlayIcon /> : <PauseIcon />}
                onClick={() => onPause(schedule, !paused)}
              >
                {paused ? "Turn on again" : "Pause"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                icon={<TrashIcon />}
                variant="danger"
                onClick={() => onDelete(schedule)}
              >
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {editing && (
        <div className="border-t border-line pt-4 pb-1">
          <ScheduleForm
            start={schedule}
            onSave={(input) => onSave(input, schedule).then(() => setEditing(false))}
            onCancel={() => setEditing(false)}
          />
        </div>
      )}
    </div>
  );
}

const EXAMPLES: { name: string; brief: string; when: When }[] = [
  {
    name: "A short practice every morning",
    brief:
      "Give me a 10 minute practice. Build on what went wrong last time, and do not repeat what I already do well.",
    when: { every: "week", days: [1, 2, 3, 4, 5, 6, 7], time: "08:00" },
  },
  {
    name: "A look back every Sunday",
    brief: "Look back at this week with me: what I did, what got better, and what to do next week.",
    when: { every: "week", days: [7], time: "19:00" },
  },
  {
    name: "A tidy library every month",
    brief: "Sort my library: file what has no folder, and tell me what looks like a duplicate.",
    when: { every: "month", day: 1, time: "09:00" },
  },
];

const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => {
  const value = String(i + 1);
  return { value, label: value };
});

const tomorrow = () => Temporal.Now.plainDateISO().add({ days: 1 }).toString();

function ScheduleForm({
  start,
  onSave,
  onCancel,
}: {
  start: Pick<ScheduleInput, "title" | "brief" | "when" | "background">;
  onSave: (input: ScheduleInput) => Promise<void>;
  onCancel: () => void;
}) {
  const id = useId();
  const { when } = start;
  const [brief, setBrief] = useState(start.brief);
  const [title, setTitle] = useState(start.title);
  const [every, setEvery] = useState<When["every"]>(when.every);
  const [days, setDays] = useState((when.every === "week" ? when.days : [1]).map(String));
  const [monthDay, setMonthDay] = useState(String(when.every === "month" ? when.day : 1));
  const [date, setDate] = useState(when.every === "once" ? when.date : tomorrow());
  const [time, setTime] = useState(when.time);
  const [background, setBackground] = useState(start.background);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ready = brief.trim() && time && (every !== "week" || days.length) && date;
  const save = async () => {
    setSaving(true);
    setError(null);
    const chosen: When =
      every === "week"
        ? { every, days: days.map(Number), time }
        : every === "month"
          ? { every, day: Number(monthDay), time }
          : { every, date, time };
    try {
      await onSave({ title: title.trim(), brief: brief.trim(), when: chosen, background });
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-brief`} className="text-[14px] font-medium">
          What should it do?
        </label>
        <Textarea
          id={`${id}-brief`}
          value={brief}
          onValueChange={setBrief}
          minRows={3}
          maxRows={10}
          limit={MAX_BRIEF}
          placeholder="Anything you could type in the chat"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-name`} className="text-[14px] font-medium">
          Name
        </label>
        <Input
          id={`${id}-name`}
          size="lg"
          value={title}
          onValueChange={setTitle}
          maxLength={MAX_TITLE}
          placeholder="Optional"
        />
      </div>
      <div className="flex flex-col gap-3">
        <SegmentedControl
          fill
          aria-label="How often"
          value={every}
          onValueChange={(next) => setEvery(next as When["every"])}
        >
          <SegmentedControlItem value="week">Weekly</SegmentedControlItem>
          <SegmentedControlItem value="month">Monthly</SegmentedControlItem>
          <SegmentedControlItem value="once">Once</SegmentedControlItem>
        </SegmentedControl>
        {every === "week" && (
          <ChoiceChips clearable={false} aria-label="Days" value={days} onValueChange={setDays}>
            {DAY_NAMES.map((name, i) => (
              <ChoiceChip key={name} value={String(i + 1)}>
                {name}
              </ChoiceChip>
            ))}
          </ChoiceChips>
        )}
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          {every === "month" && (
            <>
              On day
              <Select
                items={MONTH_DAYS}
                value={monthDay}
                onValueChange={(next) => next && setMonthDay(next)}
              >
                <SelectTrigger aria-label="Day of the month" className="w-20" />
                <SelectPopup alignItemWithTrigger={false}>
                  {MONTH_DAYS.map(({ value }) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </>
          )}
          {every === "once" && (
            <div className="w-40">
              <Input type="date" size="lg" aria-label="Date" value={date} onValueChange={setDate} />
            </div>
          )}
          {every === "week" ? "At" : "at"}
          <div className="w-36">
            <Input type="time" size="lg" aria-label="Time" value={time} onValueChange={setTime} />
          </div>
        </div>
        {every === "month" && Number(monthDay) > 28 && (
          <p className="text-[14px] text-fg-2">In a shorter month, it runs on the last day.</p>
        )}
      </div>
      <Switch
        checked={background}
        onCheckedChange={setBackground}
        label="Work in the background"
        description="For long jobs, such as research. You can keep chatting, and get the result at the end."
      />
      {error && <Callout tone="danger">{error}</Callout>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={!ready || saving} onClick={() => void save()}>
          Save
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

const BLANK: ScheduleInput = {
  title: "",
  brief: "",
  when: { every: "week", days: [1, 2, 3, 4, 5, 6, 7], time: "08:00" },
  background: false,
};

/** Everything that runs by itself in this space. */
export function RepeatsPanel({
  open,
  onOpenChange,
  schedules,
  ...rest
}: ScheduleActions &
  Running & {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    schedules: Schedule[];
  }) {
  const [adding, setAdding] = useState<ScheduleInput | null>(null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={520} maxWidth={760} resizable>
        <SheetHeader>
          <SheetTitle>Repeats</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-5 pb-6">
            {adding ? (
              <ScheduleForm
                start={adding}
                onSave={(input) => rest.onSave(input).then(() => setAdding(null))}
                onCancel={() => setAdding(null)}
              />
            ) : (
              <>
                {schedules.length ? (
                  <>
                    <Button
                      variant="primary"
                      className="self-start"
                      leadingIcon={<PlusIcon size={16} />}
                      onClick={() => setAdding(BLANK)}
                    >
                      New
                    </Button>
                    <Schedules schedules={schedules} {...rest} />
                  </>
                ) : (
                  <EmptyState
                    variant="first-use"
                    icon={<RepeatIcon size={20} />}
                    heading="Nothing runs by itself yet"
                    description="Anything you can type in the chat can also run by itself: once, every week or every month."
                  >
                    <Button
                      variant="primary"
                      leadingIcon={<PlusIcon size={16} />}
                      onClick={() => setAdding(BLANK)}
                    >
                      New
                    </Button>
                  </EmptyState>
                )}
                {schedules.length < 2 && (
                  <section className="flex flex-col items-start gap-2">
                    <h3 className="text-[15px] font-medium">Start from an example</h3>
                    {EXAMPLES.map(({ name, ...example }) => (
                      <Button
                        key={name}
                        onClick={() => setAdding({ ...BLANK, ...example, title: name })}
                      >
                        {name}
                      </Button>
                    ))}
                  </section>
                )}
                <p className="text-[14px] leading-5 text-fg-2">
                  The result waits in this space until you open it. When you have not seen the last
                  one, the next one is left out, to spare your plan. Co-Bench must be running at
                  that time. If it was off, it catches up once when it starts.
                </p>
              </>
            )}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
