import { useState } from "react";
import { type Choice, EFFORTS, type Effort, type ModelOption } from "../../shared/types.ts";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "@/components/ui/select";

const KEY = "co-bench:model";
const DEFAULT = "default";
export const EFFORT_NAMES: Record<Effort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

function saved(): Choice {
  try {
    const { model = null, effort = null } = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { model, effort };
  } catch {
    return { model: null, effort: null };
  }
}

/** Remembers the last pick, and drops what the account no longer offers. */
export function useChoice(models: ModelOption[]) {
  const [picked, setPicked] = useState(saved);
  const model = models.find((m) => m.id === (picked.model ?? DEFAULT)) ?? models[0];
  const choice: Choice = {
    model: model?.id ?? null,
    effort: EFFORTS.find((e) => e === picked.effort && model?.efforts.includes(e)) ?? null,
  };
  const pick = (change: Partial<Choice>) => {
    const next = { ...choice, ...change };
    localStorage.setItem(KEY, JSON.stringify(next));
    setPicked(next);
  };
  return { choice, pick };
}

const look =
  "h-8 w-auto! flex-none! border-transparent bg-transparent text-[13px] text-fg-2 shadow-none";

export function ModelChoice({
  models,
  choice,
  onPick,
  children,
}: {
  models: ModelOption[];
  choice: Choice;
  onPick: (change: Partial<Choice>) => void;
  children?: React.ReactNode;
}) {
  const model = models.find((m) => m.id === choice.model);
  const efforts = [
    { value: DEFAULT, label: "Default effort" },
    ...(model?.efforts ?? []).map((e) => ({ value: e, label: `${EFFORT_NAMES[e]} effort` })),
  ];
  return (
    <div className="-mt-1 flex gap-1">
      {children}
      {model && (
        <Select
          items={models.map((m) => ({ value: m.id, label: m.name }))}
          value={model.id}
          onValueChange={(id) => id && onPick({ model: id })}
        >
          <SelectTrigger size="sm" aria-label="Model" className={look} />
          <SelectPopup side="top" alignItemWithTrigger={false} className="min-w-72">
            {models.map((m) => (
              <SelectItem key={m.id} value={m.id} description={m.description}>
                {m.name}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
      {!!model?.efforts.length && (
        <Select
          items={efforts}
          value={choice.effort ?? DEFAULT}
          onValueChange={(value) =>
            onPick({ effort: model.efforts.find((e) => e === value) ?? null })
          }
        >
          <SelectTrigger size="sm" aria-label="Effort" className={look} />
          <SelectPopup side="top" alignItemWithTrigger={false}>
            {efforts.map((e) => (
              <SelectItem key={e.value} value={e.value}>
                {e.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
    </div>
  );
}
