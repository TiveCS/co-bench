import { useCallback, useEffect, useState } from "react";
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

/** Where a new space starts. Enough for most questions, and light on the plan. */
const START: Choice = { model: "sonnet", effort: "medium" };

type Saved = {
  /** The model picked in each space. Going back and forth between models makes Claude read the whole conversation anew. */
  spaces: Record<string, Choice>;
  /** From before each space had its own. It moves to the spaces that existed then. */
  forAll?: Choice;
  /** Answers in every space whose own plan is used up, until `at`, or until the user picks a model of that plan. */
  standIn?: Choice & { at: string | null };
};

function saved(): Saved {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (data.spaces) return data;
    const { model, effort = null } = data.back ?? data;
    return { spaces: {}, ...(model && { forAll: { model, effort } }) };
  } catch {
    return { spaces: {} };
  }
}

const samePlan = (a: Choice, b: Choice) => isGemini(a.model) === isGemini(b.model);

/** An account whose default is Sonnet does not list Sonnet by itself. */
const startModel = (models: ModelOption[]) =>
  models.find((m) => m.id === START.model) ??
  models.find((m) => m.id === DEFAULT) ??
  models[0] ??
  null;

export const withGemini = (models: ModelOption[], gemini: GeminiStatus | null) =>
  gemini?.state === "ok" ? [...models, ...gemini.models] : models;

/** Remembers the pick of each space, and drops what the account no longer offers. `claudeModels` is null until they are known. */
export function useChoice(
  claudeModels: ModelOption[] | null,
  gemini: GeminiStatus | null,
  spaceId: string | undefined,
) {
  const [state, setState] = useState(saved);
  /** Reads again first, because another tab may have picked something for another space. */
  const change = (next: (now: Saved) => Saved) => {
    const data = next(saved());
    localStorage.setItem(KEY, JSON.stringify(data));
    setState(data);
  };
  const { forAll, standIn } = state;
  /** Gives the one pick of before to every space there is, so only new spaces start on the new default. */
  const adopt = useCallback((spaceIds: string[]) => {
    const { forAll: old, spaces } = saved();
    if (!old) return;
    const data = { spaces: { ...Object.fromEntries(spaceIds.map((id) => [id, old])), ...spaces } };
    localStorage.setItem(KEY, JSON.stringify(data));
    setState((now) => ({ ...now, ...data, forAll: undefined }));
  }, []);
  const at = standIn?.at;
  useEffect(() => {
    if (!at) return;
    const restore = () => {
      if (Date.now() >= Date.parse(at)) change((now) => ({ ...now, standIn: undefined }));
    };
    restore();
    // A single long timer stops while a phone sleeps.
    const timer = setInterval(restore, 5_000);
    return () => clearInterval(timer);
  }, [at]);

  const own = (id: string | undefined): Choice => (id && state.spaces[id]) || forAll || START;
  const choiceFor = (id: string | undefined): Choice => {
    const mine = own(id);
    const { model: picked, effort } = standIn && !samePlan(standIn, mine) ? standIn : mine;
    // Until the models are known, a prompt must not go to another one without a word.
    if (isGemini(picked) ? !gemini : !claudeModels) return { model: picked, effort };
    const models = withGemini(claudeModels ?? [], gemini);
    const model = models.find((m) => m.id === picked) ?? startModel(models);
    return {
      model: model?.id ?? null,
      effort: EFFORTS.find((e) => e === effort && model?.efforts.includes(e)) ?? null,
    };
  };
  const choice = choiceFor(spaceId);

  /** Picking a model of the plan that was used up ends the switch in every space. */
  const pick = (part: Partial<Choice>) => {
    const next = { ...choice, ...part };
    change((now) => {
      if (now.standIn && !part.model && !samePlan(now.standIn, own(spaceId)))
        return { ...now, standIn: { ...now.standIn, ...next } };
      return {
        ...now,
        standIn: now.standIn && samePlan(now.standIn, next) ? now.standIn : undefined,
        spaces: { ...now.spaces, ...(spaceId && { [spaceId]: next }) },
      };
    });
  };
  /** What to use on the other plan: what the user picked there, or else its first model. */
  const onOther = (wantsGemini: boolean, first: string | null): Choice => {
    const mine = own(spaceId);
    if (isGemini(mine.model) === wantsGemini) return mine;
    return wantsGemini ? { model: first, effort: null } : START;
  };
  /** Until the plan resets. Without a known time, until the user picks another model. */
  const startStandIn = (other: Choice, until: string | null) =>
    change((now) => ({
      ...now,
      // When it goes back to the plan this space uses anyway, nothing stands in.
      standIn: samePlan(other, own(spaceId)) ? undefined : { ...other, at: until },
    }));
  return { adopt, choice, choiceFor, pick, standIn: startStandIn, onOther };
}

const look =
  "h-8 w-auto! min-w-0 max-sm:gap-1 max-sm:px-1.5 border-transparent bg-transparent text-[13px] text-fg-2 shadow-none";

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
    <div className="flex min-w-0 gap-1 max-sm:gap-0">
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
          // The button sits next to the model, so the word "effort" only takes room there.
          items={efforts.map((e) => ({ ...e, label: e.label.replace(" effort", "") }))}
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
