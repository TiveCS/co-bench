import { useState } from "react";
import type { Subject } from "../../shared/types.ts";
import type { PromptAttachment } from "@/components/ui/prompt-input";
import { subjectsOf, tagOf } from "./subjects.tsx";

const heldFiles = new Map<string, PromptAttachment[]>();

const readSubjects = (key: string): Subject[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
};

/** What is in the prompt box, kept for each space. The text and what it is about also outlive a reload. */
export function useDraft(spaceId: string) {
  const key = `co-bench:draft:${spaceId}`;
  const aboutKey = `co-bench:about:${spaceId}`;
  const [text, setText] = useState(() => localStorage.getItem(key) ?? "");
  const [files, setFiles] = useState<PromptAttachment[]>(() =>
    // The box frees its previews when it leaves the page.
    (heldFiles.get(spaceId) ?? readSubjects(aboutKey).map((about) => tagOf(spaceId, about))).map(
      (a) => ({
        ...a,
        preview: a.file && a.preview ? URL.createObjectURL(a.file) : a.preview,
      }),
    ),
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
      const about = subjectsOf(next);
      if (about.length) localStorage.setItem(aboutKey, JSON.stringify(about));
      else localStorage.removeItem(aboutKey);
      setFiles(next);
    },
  };
}
