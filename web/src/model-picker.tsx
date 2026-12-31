import { Combobox } from "@base-ui/react/combobox";
import { CaretUpDownIcon } from "@phosphor-icons/react/dist/csr/CaretUpDown";
import { useState } from "react";
import { type GeminiStatus, isGemini, type ModelOption } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { cn } from "@/lib/cn";
import {
  hasWords,
  SearchListItem,
  SearchListItems,
  SearchListPopup,
  wordsOf,
} from "./search-list.tsx";

type Provider = "claude" | "gemini";
const providerOf = (id: string | null): Provider => (isGemini(id) ? "gemini" : "claude");

/** A tab for each provider. A search looks through both, because the name says enough. */
export function ModelPicker({
  models,
  value,
  gemini,
  onPick,
  onCheckGemini,
  onSetUpGemini,
  className,
}: {
  models: ModelOption[];
  value: string | null;
  /** Null until it is known. */
  gemini: GeminiStatus | null;
  onPick: (id: string) => void;
  onCheckGemini: () => void;
  onSetUpGemini: () => void;
  className?: string;
}) {
  const model = models.find((m) => m.id === value) ?? null;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Provider>("claude");
  const [query, setQuery] = useState("");
  const words = wordsOf(query);
  const shown = models.filter((m) =>
    words.length ? hasWords(`${m.name} ${m.description}`, words) : providerOf(m.id) === tab,
  );
  const setUp =
    !words.length && tab === "gemini" && gemini?.state !== "ok"
      ? (gemini ?? { reason: "Looking for Gemini." })
      : null;
  return (
    <Combobox.Root<ModelOption>
      items={models}
      filteredItems={shown}
      value={model}
      onValueChange={(next) => next && onPick(next.id)}
      inputValue={query}
      onInputValueChange={(next, { reason }) => {
        // Picking one would write its name into the search.
        if (reason !== "item-press") setQuery(next);
      }}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) return;
        setQuery("");
        setTab(providerOf(value));
        if (gemini?.state !== "ok") onCheckGemini();
      }}
      isItemEqualToValue={(a, b) => a.id === b.id}
      itemToStringLabel={(m) => m.name}
      autoHighlight
    >
      <Combobox.Trigger
        aria-label="Model"
        className={cn(
          "inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-transparent px-2.5 font-medium outline-none select-none",
          "transition-[background-color,color,scale] duration-150 hover:bg-hover hover:text-fg active:scale-[0.97] data-popup-open:bg-hover data-popup-open:text-fg",
          "focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid",
          className,
        )}
      >
        <span className="truncate">{model?.name ?? "Pick a model"}</span>
        <CaretUpDownIcon size={14} className="shrink-0 text-fg-3" />
      </Combobox.Trigger>
      <SearchListPopup
        label="Pick a model"
        searchLabel="Search by name"
        placeholder="Search models"
        side="top"
        align="start"
        top={
          <SegmentedControl
            fill
            aria-label="Provider"
            value={tab}
            onValueChange={(next) => {
              setTab(next as Provider);
              setQuery("");
            }}
            className="pointer-coarse:h-10"
          >
            <SegmentedControlItem value="claude">Claude</SegmentedControlItem>
            <SegmentedControlItem value="gemini">Gemini</SegmentedControlItem>
          </SegmentedControl>
        }
      >
        {setUp ? (
          <div className="flex flex-col items-start gap-3 p-4 text-[14px] leading-5">
            <output>{setUp.reason}</output>
            {gemini && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setOpen(false);
                  onSetUpGemini();
                }}
              >
                {gemini.state === "signed-out" ? "Sign in to Google" : "Set up Gemini"}
              </Button>
            )}
          </div>
        ) : (
          <SearchListItems<ModelOption> empty="No model with that name.">
            {(m) => (
              <SearchListItem key={m.id} value={m}>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[14px] font-medium">{m.name}</span>
                  {m.description && (
                    <span className="truncate text-[13px] text-fg-3">{m.description}</span>
                  )}
                </span>
              </SearchListItem>
            )}
          </SearchListItems>
        )}
      </SearchListPopup>
    </Combobox.Root>
  );
}
