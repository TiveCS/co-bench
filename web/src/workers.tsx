import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useState } from "react";
import {
  EFFORTS,
  isGemini,
  MAX_WORKERS,
  MODEL_JOBS,
  type ModelOption,
  type Worker,
  type WorkerSettings,
} from "../../shared/types.ts";
import { AgentStatus } from "@/components/ui/agent-status";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { IconButton } from "@/components/ui/icon-button";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "./api.ts";
import { EFFORT_NAMES } from "./choice.tsx";
import { Markdown } from "./markdown.tsx";
import { STEP } from "./steps.ts";
import { StepsTaken } from "./steps-taken.tsx";
import { duration, modelAndEffort, modelName, tokenText } from "./usage.tsx";

const nameOf = (id: string | null, models: ModelOption[]) =>
  models.find((m) => m.id === id)?.name ??
  (isGemini(id)
    ? modelName(id!)
    : id
      ? id[0]!.toUpperCase() + id.slice(1)
      : "Claude's default model");

const at = (time: string | null) => (time ? new Date(time) : undefined);

type Actions = {
  onStop: (worker: Worker) => void;
  onRetry: (worker: Worker) => void;
  onTell: (worker: Worker) => void;
  onDismiss: (worker: Worker) => void;
  onReport: (worker: Pick<Worker, "id" | "title">) => void;
};

/** One worker: its job, what it does now, and a pill that opens into the rest. */
function WorkerRow({
  worker,
  models,
  onStop,
  onRetry,
  onTell,
  onDismiss,
  onReport,
  waitsForOthers,
}: Actions & { worker: Worker; models: ModelOption[]; waitsForOthers: boolean }) {
  const { title, status, steps, error, tell, usage, dismissed } = worker;
  const last = steps.at(-1);
  const over = status === "failed" || status === "stopped";
  const now =
    status === "waiting"
      ? "Waits in line"
      : status === "running"
        ? last
          ? [STEP[last.kind], last.detail].filter(Boolean).join(": ")
          : "Thinking"
        : (error ??
          (status === "stopped"
            ? worker.startedAt
              ? "What it saved is in your library"
              : "Stopped before it started"
            : tell === "told"
              ? "You have the result"
              : tell === "tap"
                ? "You did not get the result yet"
                : waitsForOthers
                  ? "You get the result when the other parts are done"
                  : "You get the result in the next answer"));
  const pill = status !== "waiting" && (
    <AgentStatus
      className="shrink-0"
      status={status}
      title={title}
      startedAt={at(worker.startedAt)}
      endedAt={at(worker.finishedAt)}
      onStop={() => onStop(worker)}
      actions={
        <>
          {over && (
            <Button size="sm" variant="primary" onClick={() => onRetry(worker)}>
              Try again
            </Button>
          )}
          {over && !dismissed && (
            <Button size="sm" onClick={() => onDismiss(worker)}>
              Dismiss
            </Button>
          )}
          {status === "done" && tell !== "told" && (
            <Button size="sm" variant="primary" onClick={() => onTell(worker)}>
              Tell me the result
            </Button>
          )}
          {status === "done" && (
            <Button size="sm" onClick={() => onReport(worker)}>
              Read the report
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-1.5 text-[14px] leading-5 text-fg-2">
        <p className="line-clamp-4 break-words text-fg">{now}</p>
        <p>
          {[
            usage ? modelAndEffort(usage) : nameOf(worker.model, models),
            ...(usage?.tokens ? [tokenText(usage.tokens)] : []),
          ].join(" · ")}
        </p>
        <StepsTaken
          steps={worker.steps}
          took={duration(worker)}
          running={status === "running"}
          counted
        />
      </div>
    </AgentStatus>
  );
  return (
    <div className="flex items-center gap-2 rounded-xl border border-line-2 bg-raised py-1.5 ps-3 pe-1.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] leading-5">{title}</p>
        <p className="truncate text-[13px] leading-5 text-fg-2">{now}</p>
      </div>
      {pill || (
        <IconButton label={`Cancel: ${title}`} onClick={() => onStop(worker)}>
          <XIcon size={16} />
        </IconButton>
      )}
    </div>
  );
}

/** Whether others still work on the same thing. */
const isPartOfMore = ({ team }: Worker, all: Worker[]) =>
  !!team && all.some((w) => w.team === team && (w.status === "waiting" || w.status === "running"));

const needsYou = (w: Worker) =>
  w.status === "waiting" ||
  w.status === "running" ||
  (w.status === "done" ? w.tell !== "told" : !w.dismissed);

/** The workers that are busy or need something, above the prompt box. */
export function WorkerDock({
  workers,
  ...rest
}: Actions & { workers: Worker[]; models: ModelOption[] }) {
  const shown = workers.filter(needsYou).toReversed();
  if (!shown.length) return null;
  return (
    <section aria-label="Workers" className="flex max-h-[30dvh] flex-col gap-1.5 overflow-y-auto">
      {shown.map((w) => (
        <WorkerRow key={w.id} worker={w} waitsForOthers={isPartOfMore(w, workers)} {...rest} />
      ))}
    </section>
  );
}

const SUGGEST = "suggest";
const DEFAULT = "default";

export function WorkersPanel({
  open,
  onOpenChange,
  workers,
  settings,
  onSettings,
  ...rest
}: Actions & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workers: Worker[];
  models: ModelOption[];
  settings: WorkerSettings;
  onSettings: (settings: WorkerSettings) => void;
}) {
  const { models } = rest;
  const counts = Array.from({ length: MAX_WORKERS + 1 }, (_, n) => ({
    value: String(n),
    label: n ? `Up to ${n}` : "Off",
  }));
  const picks = [
    { value: SUGGEST, label: "Agent suggests", description: "The best fit for each job" },
    ...models.map((m) => ({ value: m.id, label: m.name, description: m.description })),
    // Gemini's models arrive later, and are gone while it is signed out.
    ...(settings.model && !models.some((m) => m.id === settings.model)
      ? [{ value: settings.model, label: nameOf(settings.model, []), description: "" }]
      : []),
  ];
  const model = models.find((m) => m.id === settings.model);
  const efforts = [
    { value: DEFAULT, label: "Default" },
    ...EFFORTS.filter((e) => model?.efforts.includes(e)).map((e) => ({
      value: e as string,
      label: EFFORT_NAMES[e],
    })),
  ];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={440} maxWidth={640} resizable>
        <SheetHeader>
          <SheetTitle>Workers</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-6 pb-6">
            <p className="text-[15px] leading-6">
              Workers do long jobs, such as research, so you can keep talking. They use the plan
              that answers your chat.
            </p>
            <div className="flex flex-col gap-3">
              <Setting
                label="Workers at once"
                items={counts}
                value={String(settings.max)}
                onPick={(max) => onSettings({ ...settings, max: Number(max) })}
              />
              {!!settings.max && (
                <Setting
                  label="Worker model"
                  items={picks}
                  value={settings.model ?? SUGGEST}
                  onPick={(id) =>
                    onSettings({ ...settings, model: id === SUGGEST ? null : id, effort: null })
                  }
                />
              )}
              {!!settings.max && !!model?.efforts.length && (
                <Setting
                  label="Worker effort"
                  items={efforts}
                  value={settings.effort ?? DEFAULT}
                  onPick={(value) =>
                    onSettings({ ...settings, effort: EFFORTS.find((e) => e === value) ?? null })
                  }
                />
              )}
              {settings.max ? (
                !settings.model && (
                  <ul className="flex flex-col gap-1 text-[14px] leading-5 text-fg-2">
                    {Object.entries(MODEL_JOBS).map(([id, job]) => (
                      <li key={id}>
                        <strong className="font-medium text-fg">{nameOf(id, [])}</strong> for {job}
                      </li>
                    ))}
                    <li>While Gemini answers, its workers use the same Gemini model.</li>
                  </ul>
                )
              ) : (
                <Callout tone="note">
                  The agent does everything in the chat, and you wait for it.
                </Callout>
              )}
            </div>
            {!!workers.length && (
              <section className="flex flex-col gap-3">
                <h3 className="text-[17px] font-medium">In this space</h3>
                <ul className="flex flex-col gap-1.5">
                  {workers.map((w) => (
                    <li key={w.id}>
                      <WorkerRow worker={w} waitsForOthers={isPartOfMore(w, workers)} {...rest} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function Setting({
  label,
  items,
  value,
  onPick,
}: {
  label: string;
  items: { value: string; label: string; description?: string }[];
  value: string;
  onPick: (value: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="shrink-0 text-[15px]">{label}</span>
      <Select items={items} value={value} onValueChange={(next) => next && onPick(next)}>
        <SelectTrigger aria-label={label} className="w-52" />
        <SelectPopup alignItemWithTrigger={false}>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} description={item.description}>
              {item.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}

/** What a worker was asked and what it reported, word for word. */
export function WorkerReport({
  spaceId,
  worker,
  done,
  onClose,
}: {
  spaceId: string;
  worker: Pick<Worker, "id" | "title"> | null;
  /** What it did, when the space still knows it. */
  done?: Worker;
  onClose: () => void;
}) {
  return (
    <Sheet open={!!worker} onOpenChange={(open) => !open && onClose()}>
      <SheetContent defaultWidth={640} maxWidth={900} resizable>
        <SheetHeader>
          <SheetTitle>{worker?.title}</SheetTitle>
        </SheetHeader>
        <SheetBody>
          {done && (
            <div className="pb-4">
              <StepsTaken steps={done.steps} took={duration(done)} />
            </div>
          )}
          {worker && <Report key={worker.id} spaceId={spaceId} id={worker.id} />}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function Report({ spaceId, id }: { spaceId: string; id: string }) {
  const [found, setFound] = useState<{ brief: string; report: string | null } | "failed" | null>(
    null,
  );
  useEffect(() => {
    let current = true;
    api.workerReport(spaceId, id).then(
      (r) => current && setFound(r),
      () => current && setFound("failed"),
    );
    return () => {
      current = false;
    };
  }, [spaceId, id]);
  if (found === "failed") return <Callout tone="danger">The report could not be opened.</Callout>;
  if (!found) return null;
  return (
    <div className="flex flex-col gap-8 pb-8">
      <Markdown plain text={found.report ?? "There is no report."} />
      <section className="flex flex-col gap-2 border-t border-line pt-5">
        <h3 className="text-[17px] font-medium">What the agent asked for</h3>
        <Markdown plain text={found.brief} />
      </section>
    </div>
  );
}
