import { useEffect, useState } from "react";
import {
  type Choice,
  EFFORTS,
  type Effort,
  type GeminiStatus,
  isGemini,
  type ModelOption,
} from "../../shared/types.ts";
import { ModelPicker } from "./model-picker.tsx";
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

/** `back` is what comes back once a used up plan resets. */
type Picked = Choice & { back?: Choice & { at: string } };

function saved(): Picked {
  try {
    const { model = null, effort = null, back } = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { model, effort, back };
  } catch {
    return { model: null, effort: null };
  }
}

/** Remembers the last pick, and drops what the account no longer offers. */
const CLAUDE: Choice = { model: null, effort: null };
export const withGemini = (models: ModelOption[], gemini: GeminiStatus | null) =>
  gemini?.state === "ok" ? [...models, ...gemini.models] : models;

export function useChoice(claudeModels: ModelOption[], gemini: GeminiStatus | null) {
  const models = withGemini(claudeModels, gemini);
  const [picked, setPicked] = useState(saved);
  const model = models.find((m) => m.id === (picked.model ?? DEFAULT)) ?? models[0];
  // Until the Gemini models are known, a prompt must not go to Claude instead without a word.
  const unknown = !gemini && isGemini(picked.model);
  const choice: Choice = unknown
    ? { model: picked.model, effort: picked.effort }
    : {
        model: model?.id ?? null,
        effort: EFFORTS.find((e) => e === picked.effort && model?.efforts.includes(e)) ?? null,
      };
  const keep = (next: Picked) => {
    localStorage.setItem(KEY, JSON.stringify(next));
    setPicked(next);
  };
  const { back } = picked;
  useEffect(() => {
    if (!back) return;
    const restore = () => {
      if (Date.now() < Date.parse(back.at)) return;
      keep({ model: back.model, effort: back.effort });
    };
    restore();
    // A single long timer stops while a phone sleeps.
    const timer = setInterval(restore, 5_000);
    return () => clearInterval(timer);
  }, [back]);

  /** Picking a model by hand ends a switch that would have ended by itself. */
  const pick = (change: Partial<Choice>) =>
    keep({ ...choice, ...change, ...(!change.model && back && { back }) });
  /** What to use on the other plan: what the user had there, or else its first model. */
  const onOther = (wantsGemini: boolean, first: string | null): Choice =>
    back && isGemini(back.model) === wantsGemini
      ? { model: back.model, effort: back.effort }
      : { model: first, effort: null };
  /** Until the plan resets. Without a known time, until the user picks another model. */
  const standIn = (other: Choice, until: string | null) => {
    const same = (a: Choice) => isGemini(a.model) === isGemini(other.model);
    // The plan it would go back to is the one it goes to now, so nothing is left to go back to.
    if (back && same(back)) return keep(other);
    // Another prompt already made the switch.
    const from = same(choice) ? (back ?? (isGemini(other.model) ? CLAUDE : null)) : choice;
    keep({ ...other, ...(until && from && { back: { ...from, at: until } }) });
  };
  return { choice, pick, standIn, onOther };
}

const look =
  "h-8 w-auto! min-w-0 border-transparent bg-transparent text-[13px] text-fg-2 shadow-none";

export function ModelChoice({
  models: claudeModels,
  choice,
  gemini,
  onCheckGemini,
  onSetUpGemini,
  onPick,
  children,
}: {
  models: ModelOption[];
  choice: Choice;
  gemini: GeminiStatus | null;
  onCheckGemini: () => void;
  onSetUpGemini: () => void;
  onPick: (change: Partial<Choice>) => void;
  children?: React.ReactNode;
}) {
  const models = withGemini(claudeModels, gemini);
  const model = models.find((m) => m.id === choice.model);
  const efforts = [
    { value: DEFAULT, label: "Default effort" },
    ...(model?.efforts ?? []).map((e) => ({ value: e, label: `${EFFORT_NAMES[e]} effort` })),
  ];
  return (
    <div className="-mt-1 flex gap-1">
      {children}
      {!!models.length && (
        <ModelPicker
          models={models}
          value={choice.model}
          gemini={gemini}
          onPick={(id) => onPick({ model: id })}
          onCheckGemini={onCheckGemini}
          onSetUpGemini={onSetUpGemini}
          className={look}
        />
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
