import { useEffect, useState } from "react";
import type { Account, AnswerUsage, ModelTotal, Turn } from "../../shared/types.ts";
import { Callout } from "@/components/ui/callout";
import { KeyValue, KeyValueList } from "@/components/ui/key-value-list";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { UsageMeter } from "@/components/ui/usage-meter";
import { api } from "./api.ts";

const count = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "claude-opus-5-6" reads as "Opus 5.6". Anything else stays as Claude wrote it. */
function modelName(id: string) {
  const [, family, major, minor] = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|\[|$)/.exec(id) ?? [];
  return family ? `${capital(family)} ${minor ? `${major}.${minor}` : major}` : id;
}

const modelAndEffort = ({ model, effort }: Pick<AnswerUsage, "model" | "effort">) =>
  [modelName(model), effort && `${effort} effort`].filter(Boolean).join(", ");

function duration({ startedAt, finishedAt }: Turn) {
  if (!startedAt || !finishedAt) return null;
  const seconds = Math.max(1, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

export function AnswerFacts({ turn }: { turn: Turn }) {
  if (!turn.usage) return null;
  const { tokens } = turn.usage;
  const facts = [
    modelAndEffort(turn.usage),
    tokens && `${count.format(tokens.read + tokens.written)} tokens`,
    duration(turn),
  ];
  return <p className="text-[13px] text-fg-3 tabular">{facts.filter(Boolean).join(" · ")}</p>;
}

const resetTime = (iso: string) =>
  new Date(iso).toLocaleString("en", { weekday: "short", hour: "2-digit", minute: "2-digit" });

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-[15px] font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Limits({ account }: { account: Account }) {
  if (!account.limits?.length)
    return <Callout tone="note">Claude did not report your plan's limits.</Callout>;
  return account.limits.map(({ label, usedPercent, resetsAt }) => (
    <div key={label} className="flex flex-col gap-1.5">
      <UsageMeter label={label} value={usedPercent} max={100} unit="%" size="sm" />
      {resetsAt && <p className="text-[13px] text-fg-3">Resets {resetTime(resetsAt)}</p>}
    </div>
  ));
}

export function UsagePanel({
  account,
  open,
  onOpenChange,
}: {
  account: Account;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [totals, setTotals] = useState<ModelTotal[] | "failed" | null>(null);
  useEffect(() => {
    if (!open) return;
    api.usage().then(setTotals, () => setTotals("failed"));
  }, [open]);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={440} maxWidth={640} resizable>
        <SheetHeader>
          <SheetTitle>Usage</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-8 pb-6">
            <Section title="Used from your plan">
              <Limits account={account} />
            </Section>
            <Section title="Co-Bench, last 7 days">
              {totals === "failed" && (
                <Callout tone="danger">The totals could not be loaded.</Callout>
              )}
              {totals?.length === 0 && <p className="text-[14px] text-fg-2">No answers yet.</p>}
              {Array.isArray(totals) && !!totals.length && (
                <KeyValueList className="text-[14px]" labelWidth={190}>
                  {totals.map((t) => (
                    <KeyValue key={`${t.model} ${t.effort}`} label={modelAndEffort(t)}>
                      {`${t.answers} ${t.answers === 1 ? "answer" : "answers"}, ${count.format(t.tokens.read + t.tokens.written)} tokens`}
                    </KeyValue>
                  ))}
                </KeyValueList>
              )}
            </Section>
            <Section title="Account">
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
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
