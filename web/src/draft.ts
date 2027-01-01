import { useState, useSyncExternalStore } from "react";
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

/** The text in the prompt box. It changes with every key, so only what shows it follows it, and not the whole chat. */
export class DraftText {
  #key: string;
  #text: string;
  #listeners = new Set<() => void>();

  constructor(key: string) {
    this.#key = key;
    this.#text = localStorage.getItem(key) ?? "";
  }

  get = () => this.#text;

  set = (next: string) => {
    if (next) localStorage.setItem(this.#key, next);
    else localStorage.removeItem(this.#key);
    this.#text = next;
    for (const listener of this.#listeners) listener();
  };

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
}

/** Draws its children again when what `read` takes from the text changes. */
export function FromDraft<T extends string | boolean | undefined>({
  draft,
  read,
  children,
}: {
  draft: DraftText;
  read: (text: string) => T;
  children: (value: T) => React.ReactNode;
}) {
  return children(useSyncExternalStore(draft.subscribe, () => read(draft.get())));
}

/** What is in the prompt box, kept for each space. The text and what it is about also outlive a reload. */
export function useDraft(spaceId: string) {
  const aboutKey = `co-bench:about:${spaceId}`;
  const [draft] = useState(() => new DraftText(`co-bench:draft:${spaceId}`));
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
    draft,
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
