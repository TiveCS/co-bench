import { Combobox } from "@base-ui/react/combobox";
import { CaretUpDownIcon } from "@phosphor-icons/react/dist/csr/CaretUpDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useRef, useState } from "react";
import { type GeminiStatus, isGemini, type ModelOption } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { cn } from "@/lib/cn";

type Provider = "claude" | "gemini";
const providerOf = (id: string | null): Provider => (isGemini(id) ? "gemini" : "claude");

/** A tab for each provider. A search looks through both, because the name says enough. */
export function ModelPicker({
  models,
  value,
  gemini,
  onPick,
  onCheckGemini,
  className,
}: {
  models: ModelOption[];
  value: string | null;
  /** Null until it is known. */
  gemini: GeminiStatus | null;
  onPick: (id: string) => void;
  onCheckGemini: () => void;
  className?: string;
}) {
  const model = models.find((m) => m.id === value) ?? null;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Provider>("claude");
  const [query, setQuery] = useState("");
  const popup = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = models.filter((m) =>
    words.length
      ? words.every((w) => `${m.name} ${m.description}`.toLowerCase().includes(w))
      : providerOf(m.id) === tab,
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
      <Combobox.Portal>
        <Combobox.Positioner
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="z-(--z-popover) outline-none"
        >
          <Combobox.Popup
            ref={popup}
            aria-label="Pick a model"
            // On a phone the keyboard would cover the list, so it only comes with a tap on the search.
            initialFocus={(from) => (from === "touch" ? popup.current : input.current)}
            className={cn(
              "flex max-h-[min(26rem,var(--available-height))] w-[min(20rem,var(--available-width))] origin-(--transform-origin) flex-col overflow-hidden rounded-xl border border-line-2 bg-raised text-fg shadow-pop outline-none",
              "transition-[opacity,scale] duration-180 ease-out-expo data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-96 data-starting-style:opacity-0 motion-reduce:transition-none",
            )}
          >
            <div className="flex flex-col gap-2 border-b border-line p-2">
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
              <div className="flex h-8 items-center gap-2 rounded-lg border border-line-2 bg-page px-2.5 focus-within:border-fg-4 pointer-coarse:h-10">
                <MagnifyingGlassIcon size={16} className="shrink-0 text-fg-3" />
                <Combobox.Input
                  ref={input}
                  aria-label="Search by name"
                  placeholder="Search models"
                  className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-fg-3 sm:text-[13px]"
                />
              </div>
            </div>
            {setUp ? (
              <div className="flex flex-col items-start gap-3 p-4 text-[14px] leading-5">
                <output>{setUp.reason}</output>
                {gemini && (
                  <Button size="sm" onClick={onCheckGemini}>
                    Check again
                  </Button>
                )}
              </div>
            ) : (
              <>
                <Combobox.Empty className="px-4 py-6 text-center text-[14px] text-fg-2 empty:hidden">
                  No model with that name.
                </Combobox.Empty>
                <Combobox.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 outline-none empty:hidden">
                  {(m: ModelOption) => (
                    <Combobox.Item
                      key={m.id}
                      value={m}
                      className="grid cursor-default grid-cols-[16px_minmax(0,1fr)] items-center gap-x-2.5 rounded-lg px-2 py-2 outline-none data-highlighted:bg-fg/[0.08] pointer-coarse:min-h-11"
                    >
                      <Combobox.ItemIndicator className="col-start-1">
                        <CheckIcon size={14} weight="bold" />
                      </Combobox.ItemIndicator>
                      <span className="col-start-2 flex min-w-0 flex-col">
                        <span className="truncate text-[14px] font-medium">{m.name}</span>
                        {m.description && (
                          <span className="truncate text-[13px] text-fg-3">{m.description}</span>
                        )}
                      </span>
                    </Combobox.Item>
                  )}
                </Combobox.List>
              </>
            )}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
