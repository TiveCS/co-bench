import { Combobox } from "@base-ui/react/combobox";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState } from "react";
import { folderName, MAX_LABEL, topFolder } from "../../shared/folders.ts";
import type { Source } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChoiceChip, ChoiceChips } from "@/components/ui/choice-chips";
import { IconButton } from "@/components/ui/icon-button";
import {
  hasWords,
  SearchListItem,
  SearchListItems,
  SearchListPopup,
  wordsOf,
} from "./search-list.tsx";

export const hasLabels = (source: Source, labels: string[]) =>
  labels.every((l) => source.labels.includes(l));

/** True when everything with this label is in the folder of that name, so the folder already does its job. */
const repeatsFolder = (label: string, sources: Source[]) =>
  sources.every(
    ({ labels, folder }) =>
      !labels.includes(label) ||
      (folder !== null &&
        [topFolder(folder), folderName(folder)].some(
          (name) => name.toLowerCase() === label.toLowerCase(),
        )),
  );

/** One row to swipe, however many labels there are. When they do not fit, a list with a search shows them all. */
export function LabelFilter({
  sources,
  picked,
  showsFolders,
  onPick,
}: {
  sources: Source[];
  picked: string[];
  showsFolders: boolean;
  onPick: (labels: string[]) => void;
}) {
  // Each count is what would be left after picking that label too, so no choice leads to nothing.
  const counts = new Map(picked.map((l) => [l, 0]));
  for (const label of sources.filter((s) => hasLabels(s, picked)).flatMap((s) => s.labels))
    counts.set(label, (counts.get(label) ?? 0) + 1);
  const labels = [...counts]
    .filter(([l]) => picked.includes(l) || !showsFolders || !repeatsFolder(l, sources))
    .toSorted(
      ([a, x], [b, y]) =>
        Number(picked.includes(b)) - Number(picked.includes(a)) || y - x || a.localeCompare(b),
    );
  const outer = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(true);
  const some = labels.length > 0;
  useEffect(() => {
    if (!some) return;
    // Against the full width, because the button next to the row takes some of it.
    const measure = () => setFits(chips.current!.offsetWidth <= outer.current!.clientWidth);
    const sizes = new ResizeObserver(measure);
    sizes.observe(outer.current!);
    sizes.observe(chips.current!);
    return () => sizes.disconnect();
  }, [some]);
  // A picked label moves to the front, so the row goes there too.
  const first = picked.join("\n");
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.current?.scrollTo({ left: 0, behavior: calm ? "auto" : "smooth" });
  }, [first]);
  if (!some) return null;
  return (
    <div ref={outer} className="flex items-center gap-2">
      {/* The padding leaves room for the focus ring, which the row would cut off. */}
      <div
        ref={row}
        className="-m-1 min-w-0 flex-1 overflow-x-auto overscroll-x-contain p-1 [scrollbar-width:none]"
      >
        <ChoiceChips
          ref={chips}
          aria-label="Filter by label"
          value={picked}
          onValueChange={onPick}
          clearable={false}
          className="w-max flex-nowrap"
        >
          {labels.map(([label, count]) => (
            <ChoiceChip key={label} value={label} count={count} className="text-[14px]!">
              {label}
            </ChoiceChip>
          ))}
        </ChoiceChips>
      </div>
      {!!picked.length && (
        <IconButton label="Clear" onClick={() => onPick([])}>
          <XIcon size={16} />
        </IconButton>
      )}
      {!fits && <AllLabels labels={labels} picked={picked} onPick={onPick} />}
    </div>
  );
}

function AllLabels({
  labels,
  picked,
  onPick,
}: {
  labels: [label: string, count: number][];
  picked: string[];
  onPick: (labels: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const counts = new Map(labels);
  // By name, so nothing moves away under the finger when a label is picked.
  const names = [...counts.keys()].toSorted((a, b) => a.localeCompare(b));
  return (
    <Combobox.Root<string, true>
      multiple
      items={names}
      filteredItems={names.filter((n) => hasWords(n, wordsOf(query)))}
      value={picked}
      onValueChange={onPick}
      inputValue={query}
      onInputValueChange={setQuery}
      onOpenChange={(open) => open && setQuery("")}
      autoHighlight
    >
      <Combobox.Trigger aria-label="All labels" render={<Button className="shrink-0" />}>
        All labels
      </Combobox.Trigger>
      <SearchListPopup
        label="All labels"
        searchLabel="Search labels"
        placeholder="Search labels"
        side="bottom"
        align="end"
      >
        <SearchListItems<string> empty="No label with that name.">
          {(name) => (
            <SearchListItem key={name} value={name}>
              <span className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="truncate font-medium">{name}</span>
                <span className="shrink-0 text-fg-2 tabular">{counts.get(name)}</span>
              </span>
            </SearchListItem>
          )}
        </SearchListItems>
      </SearchListPopup>
    </Combobox.Root>
  );
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The user's own way to label a source. What they add or remove here, the agent leaves alone. */
export function LabelEditor({
  source,
  labels,
  onLabel,
}: {
  source: Source;
  labels: string[];
  onLabel: (label: string, on: boolean) => void;
}) {
  return (
    <section aria-label="Labels" className="flex w-full flex-col items-start gap-2">
      <h3 className="text-[13px] font-medium">Labels</h3>
      <div className="flex flex-wrap items-center gap-2">
        {source.labels.map((l) => (
          <Badge key={l} size="lg" className="max-w-full">
            <span className="truncate">{l}</span>
          </Badge>
        ))}
        <LabelPicker sources={[source]} labels={labels} onLabel={onLabel}>
          <Button size="sm" aria-label="Edit labels">
            {source.labels.length ? "Edit labels" : "Add a label"}
          </Button>
        </LabelPicker>
      </div>
    </section>
  );
}

/** Puts labels on all these sources at once, or takes them off. One that only some have goes on the rest first. */
export function LabelPicker({
  sources,
  labels,
  onLabel,
  children,
}: {
  sources: Source[];
  /** Every label in the library. */
  labels: string[];
  onLabel: (label: string, on: boolean) => void;
  /** The button that opens it. */
  children: React.ReactElement;
}) {
  const [query, setQuery] = useState("");
  const have = (label: string) => sources.filter((s) => s.labels.includes(label)).length;
  const onAll = labels.filter((l) => have(l) === sources.length);
  const written = query.trim();
  const names = labels.toSorted((a, b) => a.localeCompare(b));
  const found = names.filter((n) => hasWords(n, wordsOf(query)));
  const isNew = written !== "" && !names.some((n) => same(n, written));
  return (
    <Combobox.Root<string, true>
      multiple
      items={isNew ? [...names, written] : names}
      filteredItems={isNew ? [...found, written] : found}
      value={onAll}
      onValueChange={(next) => {
        const on = next.find((l) => !onAll.includes(l));
        const off = onAll.find((l) => !next.includes(l));
        if (on) onLabel(on, true);
        if (off) onLabel(off, false);
        setQuery("");
      }}
      inputValue={query}
      onInputValueChange={(next) => setQuery(next.slice(0, MAX_LABEL))}
      onOpenChange={(open) => open && setQuery("")}
      autoHighlight
    >
      <Combobox.Trigger render={children} />
      <SearchListPopup
        label="Edit labels"
        searchLabel="Find or name a label"
        placeholder="Find or name a label"
        side="bottom"
        align="start"
      >
        <SearchListItems<string> empty="No labels yet. Type a name to make one.">
          {(name) => (
            <SearchListItem key={name} value={name}>
              <span className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="truncate font-medium">
                  {isNew && name === written ? `Create “${name}”` : name}
                </span>
                {have(name) > 0 && !onAll.includes(name) && (
                  <span className="shrink-0 text-fg-2">{`On ${have(name)} of ${sources.length}`}</span>
                )}
              </span>
            </SearchListItem>
          )}
        </SearchListItems>
      </SearchListPopup>
    </Combobox.Root>
  );
}
