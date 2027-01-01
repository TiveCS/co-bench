import { FolderOpenIcon } from "@phosphor-icons/react/dist/csr/FolderOpen";
import { createContext, use } from "react";
import { Button } from "@/components/ui/button";
import type { Source, Subject } from "../../shared/types.ts";

/** What a source can do from the space that is open. Null on "All spaces", where there is no library and no chat. */
export const FromHere = createContext<{
  spaceId: string;
  /** Opens the library at a source, in its folder. */
  goTo: (id: string) => void;
  /** Asks the agent in the chat, and closes what is in front of it. */
  onAsk: (question: string, about: Subject[], skill?: string) => void;
} | null>(null);

/** Says where a saved thing is, and leads there. */
export function WhereButton({ source, onGo }: { source: Source; onGo?: () => void }) {
  const here = use(FromHere);
  if (!here) return null;
  const where = source.folder ?? "Library";
  return (
    <Button
      aria-label={`Go to ${source.title} in ${where}`}
      title={where}
      className="max-w-full min-w-0 self-start"
      leadingIcon={<FolderOpenIcon size={16} className="shrink-0" />}
      onClick={() => {
        onGo?.();
        here.goTo(source.id);
      }}
    >
      <span className="block truncate">{where}</span>
    </Button>
  );
}
