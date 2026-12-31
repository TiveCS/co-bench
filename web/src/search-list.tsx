import { Combobox } from "@base-ui/react/combobox";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useRef } from "react";
import { cn } from "@/lib/cn";

/** The words of a search. Every one has to be in what it finds. */
export const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);
export const hasWords = (text: string, words: string[]) =>
  words.every((w) => text.toLowerCase().includes(w));

/** A list with a search above it, that opens from a button. It goes inside a Combobox.Root. */
export function SearchListPopup({
  label,
  searchLabel,
  placeholder,
  side,
  align,
  top,
  children,
}: {
  label: string;
  searchLabel: string;
  placeholder: string;
  side: "top" | "bottom";
  align: "start" | "end";
  top?: React.ReactNode;
  children: React.ReactNode;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Combobox.Portal>
      <Combobox.Positioner
        side={side}
        align={align}
        sideOffset={6}
        collisionPadding={8}
        className="z-(--z-popover) outline-none"
      >
        <Combobox.Popup
          ref={popup}
          aria-label={label}
          // On a phone the keyboard would cover the list, so it only comes with a tap on the search.
          initialFocus={(from) => (from === "touch" ? popup.current : input.current)}
          className={cn(
            "flex max-h-[min(26rem,var(--available-height))] w-[min(20rem,var(--available-width))] origin-(--transform-origin) flex-col overflow-hidden rounded-xl border border-line-2 bg-raised text-fg shadow-pop outline-none",
            "transition-[opacity,scale] duration-180 ease-out-expo data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-96 data-starting-style:opacity-0 motion-reduce:transition-none",
          )}
        >
          <div className="flex flex-col gap-2 border-b border-line p-2">
            {top}
            <div className="flex h-8 items-center gap-2 rounded-lg border border-line-2 bg-page px-2.5 focus-within:border-fg-4 pointer-coarse:h-10">
              <MagnifyingGlassIcon size={16} className="shrink-0 text-fg-3" />
              <Combobox.Input
                ref={input}
                aria-label={searchLabel}
                placeholder={placeholder}
                className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-fg-3 sm:text-[13px]"
              />
            </div>
          </div>
          {children}
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  );
}

export function SearchListItems<T>({
  empty,
  children,
}: {
  empty: string;
  children: (item: T) => React.ReactNode;
}) {
  return (
    <>
      <Combobox.Empty className="px-4 py-6 text-center text-[14px] text-fg-2 empty:hidden">
        {empty}
      </Combobox.Empty>
      <Combobox.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 outline-none empty:hidden">
        {children}
      </Combobox.List>
    </>
  );
}

export function SearchListItem({ value, children }: { value: unknown; children: React.ReactNode }) {
  return (
    <Combobox.Item
      value={value}
      className="grid cursor-default grid-cols-[16px_minmax(0,1fr)] items-center gap-x-2.5 rounded-lg px-2 py-2 outline-none data-highlighted:bg-fg/[0.08] pointer-coarse:min-h-11"
    >
      <Combobox.ItemIndicator className="col-start-1">
        <CheckIcon size={14} weight="bold" />
      </Combobox.ItemIndicator>
      <span className="col-start-2 min-w-0">{children}</span>
    </Combobox.Item>
  );
}
