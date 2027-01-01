import { useEffect, useState } from "react";
import type {
  StorageStatus,
  Account,
  GeminiStatus,
  Tokens,
  AnswerUsage,
  ModelTotal,
  PlanLimit,
  Turn,
} from "../../shared/types.ts";
import { isGemini } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TwoStepConfirm } from "@/components/ui/two-step-confirm";
import { Callout } from "@/components/ui/callout";
import { KeyValue, KeyValueList } from "@/components/ui/key-value-list";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ProgressRing } from "@/components/ui/progress-ring";
import { ProgressBar } from "@/components/ui/progress-bar";
import { UsageMeter } from "@/components/ui/usage-meter";
import { api } from "./api.ts";
import { timeText, timeTitle } from "./time.ts";
import { cn } from "@/lib/cn";

export const count = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "claude-opus-5-6" reads as "Opus 5.6", and "gemini-4-neon" as "Gemini 4 Neon". Anything else stays as the provider wrote it. */
export function modelName(id: string) {
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|\[|$)/.exec(id) ?? [];
  if (family) return `${capital(family)} ${minor ? `${major}.${minor}` : major}`;
  return isGemini(id) ? id.split("-").map(capital).join(" ") : id;
}

export const modelAndEffort = ({ model, effort }: Pick<AnswerUsage, "model" | "effort">) =>
  [modelName(model), effort && `${effort} effort`].filter(Boolean).join(", ");

export function duration({ startedAt, finishedAt }: Pick<Turn, "startedAt" | "finishedAt">) {
  if (!startedAt || !finishedAt) return null;
  const seconds = Math.max(1, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

const NEAR = 60;
const CLOSE = 80;
const heat = (percent: number) =>
  percent >= CLOSE ? "text-danger" : percent >= NEAR ? "text-warning" : undefined;

/** Fills up as the plan is used: green, orange from 60%, red from 80%. The button around it says the numbers. */
function UsedRing({ percent, size }: { percent: number; size: "sm" | "md" }) {
  const color = percent >= NEAR ? "var(--warning)" : "var(--success)";
  return (
    <ProgressRing
      aria-hidden
      value={percent}
      size={size}
      // Buttons shrink every icon in them, and this drawing is the size of its ring.
      className="[&>svg]:size-full!"
      // Without this, a full ring turns green with a tick, as if using everything up were a goal.
      error={percent >= CLOSE}
      style={{ "--fg": color } as React.CSSProperties}
    />
  );
}

/** When a used up plan has room again. With two full limits, the later one counts. */
export const fullUntil = (limits: PlanLimit[] | null | undefined) =>
  (limits ?? [])
    .filter((l) => l.usedPercent >= 100)
    .flatMap((l) => l.resetsAt ?? [])
    .toSorted((a, b) => Date.parse(a) - Date.parse(b))
    .at(-1) ?? null;

/** The two limits everyone has. One for a single model joins them once it is close. */
export function LimitsNow({ limits, provider }: { limits: PlanLimit[]; provider: string | null }) {
  const shown = limits.filter(
    (l) => l.label === "5 hours" || l.label === "Week" || l.usedPercent >= CLOSE,
  );
  const fullest = limits.toSorted((a, b) => b.usedPercent - a.usedPercent)[0];
  return (
    <>
      <span className="flex gap-3 max-sm:hidden">
        {provider}
        {shown.map(({ label, usedPercent }) => (
          <span key={label} className="flex items-center gap-1.5">
            <UsedRing percent={usedPercent} size="sm" />
            {label} <span className={cn("tabular", heat(usedPercent))}>{usedPercent}%</span>
          </span>
        ))}
      </span>
      {fullest && (
        <span className="sm:hidden">
          <UsedRing percent={fullest.usedPercent} size="md" />
        </span>
      )}
    </>
  );
}

/** The meter has one warning color, so close to the limit that color becomes red. */
const RED = { "--warning": "var(--danger)" } as React.CSSProperties;

/** How much of what was read had been read before, in percent. */
export function reusedPercent(totals: ModelTotal[]) {
  const sum = (part: "read" | "cached") => totals.reduce((n, t) => n + t.tokens[part], 0);
  return sum("read") ? Math.round((sum("cached") / sum("read")) * 100) : 0;
}

/** Every step reads the conversation again, so one total would make a short answer look huge. */
export const tokenText = ({ read, cached, written }: Tokens) =>
  [
    `${count.format(read - cached + written)} new tokens`,
    ...(cached ? [`${count.format(cached)} reused`] : []),
  ].join(", ");

export function AnswerFacts({ turn }: { turn: Turn }) {
  if (!turn.usage) return null;
  const { tokens } = turn.usage;
  // Counted here and not by the model, so the numbers are always right.
  const opened = turn.steps.filter((s) => s.kind === "open").length;
  const saves = new Set(turn.steps.filter((s) => s.kind === "save").map((s) => s.detail));
  const kept = turn.sources.filter((s) => s.url && saves.has(s.title)).length;
  const facts = [
    !!opened && `Opened ${opened} ${opened === 1 ? "page" : "pages"}`,
    !!kept && `Saved ${kept} new`,
    modelAndEffort(turn.usage),
    tokens && tokenText(tokens),
    duration(turn),
    turn.finishedAt && timeTitle(turn.finishedAt),
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {isGemini(turn.usage.model) && <Badge tone="info">Answered by Gemini</Badge>}
      <p className="text-[13px] text-fg-3 tabular">{facts.filter(Boolean).join(" · ")}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-[15px] font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Limits({ limits, provider }: { limits: PlanLimit[] | null; provider: string }) {
  if (!limits?.length)
    return <Callout tone="note">{provider} did not report your plan's limits.</Callout>;
  return limits.map(({ label, usedPercent, resetsAt }) => (
    <div key={label} className="flex flex-col gap-1.5">
      <UsageMeter
        label={label}
        value={usedPercent}
        max={100}
        unit="%"
        size="sm"
        warnAt={NEAR / 100}
        style={usedPercent >= CLOSE ? RED : undefined}
      />
      {resetsAt && <p className="text-[13px] text-fg-3">Resets {timeText(resetsAt)}</p>}
    </div>
  ));
}

export function UsagePanel({
  account,
  gemini,
  geminiLimits,
  geminiFirst,
  onSetUpGemini,
  onSignOutOfGemini,
  open,
  onOpenChange,
}: {
  account: Account | null;
  gemini: GeminiStatus | null;
  geminiLimits: PlanLimit[] | null;
  /** Whoever answers now comes first. */
  geminiFirst: boolean;
  onSetUpGemini: () => void;
  onSignOutOfGemini: () => Promise<unknown>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [totals, setTotals] = useState<ModelTotal[] | "failed" | null>(null);
  useEffect(() => {
    if (!open) return;
    api.storage().then(setStorage, () => setStorage(null));
    api.usage().then(setTotals, () => setTotals("failed"));
  }, [open]);
  const plans = [
    account && (
      <Section key="claude" title="Used from your Claude plan">
        <Limits limits={account.limits} provider="Claude" />
      </Section>
    ),
    <Section key="gemini" title={gemini?.state === "ok" ? "Used from your Gemini plan" : "Gemini"}>
      {gemini?.state === "ok" ? (
        <Limits limits={geminiLimits} provider="Google" />
      ) : (
        <>
          <p className="text-[14px] leading-5">{gemini ? gemini.reason : "Looking for Gemini."}</p>
          {gemini && (
            <Button size="sm" className="self-start" onClick={onSetUpGemini}>
              {gemini.state === "signed-out" ? "Sign in to Google" : "Set up Gemini"}
            </Button>
          )}
        </>
      )}
    </Section>,
  ];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={440} maxWidth={640} resizable>
        <SheetHeader>
          <SheetTitle>Usage</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-8 pb-6">
            {geminiFirst ? plans.toReversed() : plans}
            <Section title="Co-Bench, last 7 days">
              {totals === "failed" && (
                <Callout tone="danger">The totals could not be loaded.</Callout>
              )}
              {totals?.length === 0 && <p className="text-[14px] text-fg-2">No answers yet.</p>}
              {Array.isArray(totals) && !!totals.length && (
                <KeyValueList className="text-[14px]" labelWidth={190}>
                  {totals.map((t) => (
                    <KeyValue
                      key={`${t.model} ${t.effort}`}
                      label={modelAndEffort(t)}
                      truncate="none"
                    >
                      {`${t.answers} ${t.answers === 1 ? "answer" : "answers"}, ${tokenText(t.tokens)}`}
                    </KeyValue>
                  ))}
                </KeyValueList>
              )}
              {Array.isArray(totals) && !!totals.length && (
                <>
                  <ProgressBar label="Reused" value={reusedPercent(totals)} />
                  <p className="text-[14px] leading-5 text-fg-2">
                    The conversation is read again at each step of an answer. Reused is what was
                    still ready from before, so it costs much less to read. It drops when you switch
                    models or come back after an hour.
                  </p>
                </>
              )}
            </Section>
            {storage && (
              <Section title="Where your files are">
                <KeyValueList className="text-[14px]">
                  <KeyValue label="Pages and pictures">
                    {storage.bucket ? `S3, ${storage.bucket}` : "This computer"}
                  </KeyValue>
                  {storage.bucket && (
                    <KeyValue label="Waiting to move">
                      {storage.waiting
                        ? `${storage.waiting} ${storage.waiting === 1 ? "file" : "files"}`
                        : "Nothing"}
                    </KeyValue>
                  )}
                  <KeyValue label="Folder" truncate="none">
                    {storage.folder}
                  </KeyValue>
                </KeyValueList>
              </Section>
            )}
            {gemini?.state === "ok" && (
              <Section title="Google account">
                <p className="text-[14px] leading-5">
                  Signed in. Paid credits stay off, so Gemini stops at its limit.
                </p>
                {gemini.canSignOut && (
                  <TwoStepConfirm
                    size="sm"
                    className="self-start"
                    onConfirm={() => void onSignOutOfGemini()}
                  >
                    Sign out of Google
                  </TwoStepConfirm>
                )}
              </Section>
            )}
            {account && (
              <Section title="Claude account">
                <KeyValueList className="text-[14px]">
                  <KeyValue label="Provider">{account.provider}</KeyValue>
                  <KeyValue label="Signed in as" emptyLabel="Not reported">
                    {account.email}
                  </KeyValue>
                  <KeyValue label="Plan">{capital(account.plan)}</KeyValue>
                  <KeyValue label="Paid extra usage" emptyLabel="Not reported">
                    {account.extraUsage === null ? null : account.extraUsage ? "On" : "Off"}
                  </KeyValue>
                </KeyValueList>
              </Section>
            )}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
