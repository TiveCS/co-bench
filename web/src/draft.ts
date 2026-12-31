import { useState } from "react";
import type { PromptAttachment } from "@/components/ui/prompt-input";

const heldFiles = new Map<string, PromptAttachment[]>();

/** What is in the prompt box, kept for each space. The text also outlives a reload. */
export function useDraft(spaceId: string) {
  const key = `co-bench:draft:${spaceId}`;
  const [text, setText] = useState(() => localStorage.getItem(key) ?? "");
  const [files, setFiles] = useState<PromptAttachment[]>(() =>
    // The box frees its previews when it leaves the page.
    (heldFiles.get(spaceId) ?? []).map((a) => ({
      ...a,
      preview: a.file && a.preview && URL.createObjectURL(a.file),
    })),
  );
  return {
    draft: text,
    setDraft: (next: string) => {
      if (next) localStorage.setItem(key, next);
      else localStorage.removeItem(key);
      setText(next);
    },
    attached: files,
    setAttached: (next: PromptAttachment[]) => {
      heldFiles.set(spaceId, next);
      setFiles(next);
    },
  };
}
