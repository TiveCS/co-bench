import { useState } from "react";
import type { Source } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { ChoiceChip, ChoiceChips } from "@/components/ui/choice-chips";

const FIRST = 8;

export const hasLabels = (source: Source, labels: string[]) =>
  labels.every((l) => source.labels.includes(l));

/** Each count is what would be left after picking that label too, so no choice leads to nothing. */
export function LabelFilter({
  sources,
  picked,
  onPick,
}: {
  sources: Source[];
  picked: string[];
  onPick: (labels: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  const left = sources.filter((s) => hasLabels(s, picked)).flatMap((s) => s.labels);
  const counts = new Map(picked.map((l) => [l, 0]));
  for (const label of left) counts.set(label, (counts.get(label) ?? 0) + 1);
  const labels = [...counts].toSorted(
    ([a, x], [b, y]) =>
      Number(picked.includes(b)) - Number(picked.includes(a)) || y - x || a.localeCompare(b),
  );
  if (!labels.length) return null;
  const shown = all ? labels : labels.slice(0, Math.max(FIRST, picked.length));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ChoiceChips aria-label="Filter by label" value={picked} onValueChange={onPick}>
        {shown.map(([label, count]) => (
          <ChoiceChip key={label} value={label} count={count} className="text-[14px]!">
            {label}
          </ChoiceChip>
        ))}
      </ChoiceChips>
      {labels.length > shown.length && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          {`${labels.length - shown.length} more`}
        </Button>
      )}
    </div>
  );
}
