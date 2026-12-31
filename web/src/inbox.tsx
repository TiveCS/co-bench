import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { useState } from "react";
import { type Find, KEEP_FINDS_DAYS } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";

export function Inbox({
  finds,
  onBack,
  onSave,
  onDismiss,
}: {
  finds: Find[];
  onBack: () => void;
  onSave: (find: Find) => Promise<void>;
  onDismiss: (finds: Find[]) => void;
}) {
  return (
    <div className="flex flex-col gap-4 pb-6">
      <div className="flex items-center gap-1">
        <IconButton label="Library" onClick={onBack}>
          <ArrowLeftIcon size={18} />
        </IconButton>
        <h3 className="flex-1 text-[17px] font-medium">Inbox</h3>
        {finds.length > 1 && (
          <Button variant="ghost" onClick={() => onDismiss(finds)}>
            Dismiss all
          </Button>
        )}
      </div>
      {finds.length ? (
        <>
          <p className="text-[14px] text-fg-2">
            Good finds the agent did not save. Ignore them and they leave after {KEEP_FINDS_DAYS}{" "}
            days.
          </p>
          <ul className="flex flex-col divide-y divide-line">
            {finds.map((find) => (
              <FindRow key={find.id} find={find} onSave={onSave} onDismiss={onDismiss} />
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          variant="first-use"
          heading="Nothing is waiting"
          description="Extra finds land here when the agent looks for sources."
        />
      )}
    </div>
  );
}

function FindRow({
  find,
  onSave,
  onDismiss,
}: {
  find: Find;
  onSave: (find: Find) => Promise<void>;
  onDismiss: (finds: Find[]) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(find);
    } catch (e) {
      setError(e instanceof Error ? e.message : "It could not be saved.");
    }
    setSaving(false);
  };
  return (
    <li className="flex flex-col gap-2 py-4">
      <div>
        <h4 className="text-[16px] leading-5 font-medium">{find.title}</h4>
        <p className="mt-0.5 text-[14px] text-fg-2">
          {new URL(find.url).hostname.replace(/^www\./, "")}
        </p>
      </div>
      <p className="text-[15px] leading-5">{find.reason}</p>
      {error && <Callout tone="warning">{error}</Callout>}
      <div className="flex flex-wrap gap-2">
        <Button aria-label={`Save ${find.title}`} loading={saving} onClick={() => void save()}>
          Save
        </Button>
        <Button
          variant="ghost"
          aria-label={`Open ${find.title}`}
          onClick={() => window.open(find.url, "_blank", "noopener")}
        >
          Open
        </Button>
        <Button
          variant="ghost"
          aria-label={`Dismiss ${find.title}`}
          onClick={() => onDismiss([find])}
        >
          Dismiss
        </Button>
      </div>
    </li>
  );
}
