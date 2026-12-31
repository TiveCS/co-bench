import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { useEffect, useRef, useState } from "react";
import { type Added, MAX_ADDED } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Dropzone } from "@/components/ui/dropzone";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { UploadList, useUploads } from "@/components/ui/upload-list";
import { api } from "./api.ts";

/** Files on their way to a library. It lives above the spaces, so going to another one does not stop them. */
export function useAdding(onAdded: (added: Added) => void) {
  const [homes] = useState(() => new WeakMap<File, string>());
  const [places, setPlaces] = useState<Record<string, string>>({});
  const { add, items, ...actions } = useUploads({
    upload: async (file, ctx) => onAdded(await api.addFile(homes.get(file)!, file, ctx)),
  });
  const busy = items.some((i) => i.status !== "done" && i.status !== "error");
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  return (spaceId: string) => ({
    ...actions,
    items: items.filter((i) => places[i.id] === spaceId),
    add: (files: File[]) => {
      for (const file of files) homes.set(file, spaceId);
      const ids = add(files);
      setPlaces((all) => ({ ...all, ...Object.fromEntries(ids.map((id) => [id, spaceId])) }));
    },
  });
}

export type Adding = ReturnType<ReturnType<typeof useAdding>>;

export function AddSources({
  adding,
  onLink,
  onBack,
}: {
  adding: Adding;
  onLink: (link: string) => Promise<void>;
  onBack: () => void;
}) {
  const { add, items, onCancel, onRetry, onRemove, onRetryAll, onClearCompleted } = adding;
  const [link, setLink] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onLink(link.trim());
      setLink("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "This link could not be saved.");
    }
    setSaving(false);
    box.current?.focus();
  };
  return (
    <div className="flex flex-col gap-5 pb-6">
      <div className="flex items-center gap-1">
        <IconButton label="Back to the library" onClick={onBack}>
          <ArrowLeftIcon size={18} />
        </IconButton>
        <h3 className="text-[17px] font-medium">Add to the library</h3>
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim() && !saving) void save();
        }}
      >
        <div className="flex items-center gap-2">
          <Input
            ref={box}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            readOnly={saving}
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            aria-label="Link"
            placeholder="Paste a link to a page, video or PDF"
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="primary" loading={saving} disabled={!link.trim()}>
            Save link
          </Button>
        </div>
        {error && <Callout tone="warning">{error}</Callout>}
      </form>
      <Dropzone
        maxSize={MAX_ADDED}
        onFilesAccepted={add}
        hint="Photos, PDF, Word and text files, up to 48 MB each"
      />
      {!!items.length && (
        <UploadList
          label="Files you added"
          items={items}
          onCancel={onCancel}
          onRetry={onRetry}
          onRemove={onRemove}
          onRetryAll={onRetryAll}
          onClearCompleted={onClearCompleted}
        />
      )}
      <p className="text-[14px] leading-5 text-fg-2">
        This does not use your Claude limit. The agent puts what you add in folders the next time
        you ask something here.
      </p>
    </div>
  );
}
