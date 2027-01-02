import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { FileTextIcon } from "@phosphor-icons/react/dist/csr/FileText";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { useEffect, useMemo, useState } from "react";
import {
  type CommandGroup,
  type CommandItem,
  CommandPalette,
  scoreCommand,
} from "@/components/ui/command-palette";
import type { SearchHit, Source, Space } from "../../shared/types.ts";
import { api } from "./api.ts";

const GO_KEYS = "mod+p";
const TITLES = 8;
const INSIDE = 6;
/** Typing goes on for about this long between two letters. */
const PAUSE = 150;

const LEAVE = "co-bench:leave";
/** Closes windows that keep to themselves whether they are open, because the user goes somewhere else. */
export const leaveWindows = () => window.dispatchEvent(new Event(LEAVE));
export function useLeave(onLeave: () => void) {
  useEffect(() => {
    window.addEventListener(LEAVE, onLeave);
    return () => window.removeEventListener(LEAVE, onLeave);
  });
}

const readRecent = (key: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
};

/** What the server finds inside the sources of this space, for the words typed last. */
function useInside(spaceId: string | undefined, query: string) {
  const [found, setFound] = useState<{ query: string; hits: SearchHit[] } | null>(null);
  useEffect(() => {
    if (!spaceId || !query) return;
    let current = true;
    const wait = setTimeout(() => {
      const show = (hits: SearchHit[]) => current && setFound({ query, hits });
      api.search(spaceId, query).then(show, () => show([]));
    }, PAUSE);
    return () => {
      current = false;
      clearTimeout(wait);
    };
  }, [spaceId, query]);
  const isNew = found?.query === query;
  return { hits: isNew ? found.hits : [], searching: !!spaceId && !!query && !isNew };
}

/** One list to reach everything from the keyboard: spaces, pages, sources, skills, the model and its effort. */
export function GoAnywhere({
  space,
  spaces,
  groups,
  sources = [],
  open,
  onOpenChange,
  onSpace,
  onSource,
}: {
  /** The open space. Left out where none is. */
  space?: Space;
  spaces: Space[];
  groups: CommandGroup[];
  sources?: Source[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSpace: (space: Space) => void;
  onSource?: (source: Source) => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.trim();
  const { hits, searching } = useInside(open ? space?.id : undefined, words);
  const key = `co-bench:recent:${space?.id ?? "all"}`;
  const [recent, setRecent] = useState(() => readRecent(key));
  const all = useMemo(() => {
    const item = (source: Source): CommandItem => ({
      id: `source:${source.id}`,
      label: source.title,
      hint: source.folder ?? undefined,
      keywords: source.labels,
      icon: <FileTextIcon size={16} />,
      onSelect: () => onSource?.(source),
    });
    // Hundreds of rows would make every letter slow, so only the best ones become rows.
    const titles = words
      ? sources
          .map((source) => ({ source, score: scoreCommand(item(source), words)?.score ?? 0 }))
          .filter(({ score }) => score > 0)
          .toSorted((a, b) => b.score - a.score)
          .slice(0, TITLES)
          .map(({ source }) => source)
      : sources.filter((s) => recent.includes(`source:${s.id}`));
    const inside = hits
      .filter(({ source }) => source.here && !titles.some((t) => t.id === source.id))
      .slice(0, INSIDE);
    return [
      ...groups,
      {
        heading: "Spaces",
        items: spaces
          .filter((s) => s.id !== space?.id)
          .map((s) => ({
            id: `space:${s.id}`,
            label: s.name,
            hint: "Space",
            icon: <StackIcon size={16} />,
            onSelect: () => onSpace(s),
          })),
      },
      { heading: words ? "Sources" : "Sources you opened", items: titles.map(item) },
      {
        heading: "Inside your sources",
        items: inside.map(({ source, excerpt }) => ({
          ...item(source),
          hint: excerpt,
          icon: <BooksIcon size={16} />,
          // The server found it by these words, which the title may not have.
          keywords: words.split(/\s+/),
        })),
      },
    ].filter((group) => group.items.length);
  }, [groups, hits, onSource, onSpace, recent, sources, space, spaces, words]);
  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      onQueryChange={setQuery}
      hotkey={GO_KEYS}
      label="Go to anything"
      placeholder={space ? "Go to a page, source, skill or model" : "Go to a space"}
      groups={all}
      loading={searching}
      recentLimit={5}
      recent={recent}
      onRecentChange={(ids) => {
        setRecent(ids);
        localStorage.setItem(key, JSON.stringify(ids));
      }}
    />
  );
}
