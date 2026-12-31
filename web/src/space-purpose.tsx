import { PURPOSE_TEXT, SPACE_PURPOSES, type SpacePurpose } from "../../shared/space-purpose.ts";
import { RadioCard, RadioCardGroup } from "@/components/ui/radio-card";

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
