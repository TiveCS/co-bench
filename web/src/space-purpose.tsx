import { PURPOSE_TEXT, SPACE_PURPOSES, type SpacePurpose } from "../../shared/space-purpose.ts";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "@/components/ui/select";

const known = (value: string | null) => SPACE_PURPOSES.find((p) => p === value);

/** Everything a space can be for, shown at once when a space is made. */
export function PurposeList({
  value,
  onPick,
  onDone,
}: {
  value: SpacePurpose | null;
  onPick: (purpose: SpacePurpose) => void;
  onDone: () => void;
}) {
  return (
    <RadioCardGroup
      aria-label="What this space is for"
      value={value ?? ""}
      onValueChange={(next) => {
        const purpose = known(next);
        if (purpose) onPick(purpose);
      }}
      className="sm:grid-cols-2"
    >
      {SPACE_PURPOSES.map((purpose) => (
        <RadioCard
          key={purpose}
          value={purpose}
          title={PURPOSE_TEXT[purpose].name}
          description={PURPOSE_TEXT[purpose].what}
          onPointerUp={() => setTimeout(onDone)}
        />
      ))}
    </RadioCardGroup>
  );
}

/** Shows what the open space is for, and changes it. */
export function PurposeChoice({
  value,
  onPick,
}: {
  value: SpacePurpose;
  onPick: (purpose: SpacePurpose) => void;
}) {
  return (
    <Select
      items={SPACE_PURPOSES.map((p) => ({ value: p, label: PURPOSE_TEXT[p].name }))}
      value={value}
      onValueChange={(next) => {
        const purpose = known(next);
        if (purpose && purpose !== value) onPick(purpose);
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label="Purpose"
        className="h-9 w-auto! flex-none! text-[13px] max-md:hidden"
      />
      <SelectPopup alignItemWithTrigger={false} className="min-w-72">
        {SPACE_PURPOSES.map((p) => (
          <SelectItem key={p} value={p} description={PURPOSE_TEXT[p].what}>
            {PURPOSE_TEXT[p].name}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
