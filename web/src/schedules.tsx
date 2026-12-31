import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState } from "react";
import { DAY_NAMES, type Schedule, type When, whenText } from "../../shared/schedule.ts";
import type { Worker } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { ChoiceChip, ChoiceChips } from "@/components/ui/choice-chips";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { STEP } from "./steps.ts";

export type ScheduleActions = {
  onRun: (schedule: Schedule) => void;
  onChange: (schedule: Schedule, change: Partial<When & { paused: boolean }>) => void;
  onDelete: (schedule: Schedule) => void;
  /** Changing what it looks for is done by telling the agent. */
  onRewrite: (schedule: Schedule) => void;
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

export function Schedules({
  schedules,
  workers,
  ...actions
}: ScheduleActions & { schedules: Schedule[]; workers: Worker[] }) {
  if (!schedules.length) return null;
  return (
    <ul aria-label="Repeats" className="flex flex-col gap-2">
      {schedules.map((s) => (
        <li key={s.id}>
          <ScheduleRow
            schedule={s}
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

function ScheduleRow({
  schedule,
  worker,
  onRun,
  onChange,
  onDelete,
  onRewrite,
}: ScheduleActions & { schedule: Schedule; worker?: Worker }) {
  const [editing, setEditing] = useState(false);
  const { title, paused, nextAt, waits } = schedule;
  const step = worker?.steps.at(-1);
  const now = worker
    ? worker.status === "waiting"
      ? "Waits for a free worker"
      : `Runs now: ${step ? STEP[step.kind].toLowerCase() : "thinking"}`
    : paused
      ? "Paused"
      : waits
        ? `Waits. ${waits}`
        : nextAt && `Next: ${day(nextAt)}`;
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line-2 bg-raised p-3 ps-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-[15px] leading-5 font-medium break-words">{title}</p>
          <p className="text-[14px] leading-5 text-fg-2">{whenText(schedule)}</p>
          <p className="text-[14px] leading-5 text-fg-2">{now}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="sm"
            disabled={!!worker}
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
                onClick={() => onChange(schedule, { paused: !paused })}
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
        <EditSchedule
          schedule={schedule}
          onRewrite={() => onRewrite(schedule)}
          onSave={(when) => {
            setEditing(false);
            onChange(schedule, when);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function EditSchedule({
  schedule,
  onSave,
  onCancel,
  onRewrite,
}: {
  schedule: Schedule;
  onSave: (when: When) => void;
  onCancel: () => void;
  onRewrite: () => void;
}) {
  const [days, setDays] = useState(schedule.days.map(String));
  const [time, setTime] = useState(schedule.time);
  return (
    <div className="flex flex-col gap-4 border-t border-line pt-4 pb-1">
      <ChoiceChips clearable={false} aria-label="Days" value={days} onValueChange={setDays}>
        {DAY_NAMES.map((name, i) => (
          <ChoiceChip key={name} value={String(i + 1)}>
            {name}
          </ChoiceChip>
        ))}
      </ChoiceChips>
      <Input
        type="time"
        size="lg"
        aria-label="Time"
        className="w-36"
        value={time}
        onValueChange={setTime}
      />
      <div className="flex flex-col items-start gap-2">
        <p className="text-[14px] font-medium">What it looks for</p>
        <p className="max-h-40 overflow-auto text-[14px] leading-5 break-words whitespace-pre-wrap text-fg-2">
          {schedule.brief}
        </p>
        <Button size="sm" onClick={onRewrite}>
          Change what it looks for
        </Button>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={!days.length || !time}
          onClick={() => onSave({ days: days.map(Number), time })}
        >
          Save
        </Button>
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
