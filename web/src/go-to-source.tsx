import { FolderOpenIcon } from "@phosphor-icons/react/dist/csr/FolderOpen";
import { createContext, use } from "react";
import { Button } from "@/components/ui/button";
import type { Source } from "../../shared/types.ts";

/** Opens the library at a source, in its folder. */
export const GoToSource = createContext<((id: string) => void) | null>(null);

/** Says where a saved thing is, and leads there. */
export function WhereButton({ source, onGo }: { source: Source; onGo?: () => void }) {
  const go = use(GoToSource);
  if (!go) return null;
  const where = source.folder ?? "Library";
  return (
    <Button
      aria-label={`Go to ${source.title} in ${where}`}
      title={where}
      className="max-w-full min-w-0 self-start"
      leadingIcon={<FolderOpenIcon size={16} className="shrink-0" />}
      onClick={() => {
        onGo?.();
        go(source.id);
      }}
    >
      <span className="block truncate">{where}</span>
    </Button>
  );
}
