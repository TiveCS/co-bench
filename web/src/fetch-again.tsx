import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/toast";
import type { Source, TranscriptLanguage } from "../../shared/types.ts";
import { api } from "./api.ts";

const LANGUAGES: [TranscriptLanguage, string][] = [
  ["spoken", "Spoken language"],
  ["en", "English"],
  ["ja", "Japanese"],
];

/** For a transcript in the wrong language, or one that never came. */
export function FetchAgainButton({ source }: { source: Source }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const fetchIn = async (language: TranscriptLanguage) => {
    setBusy(true);
    // A toast, because the user can close the card meanwhile.
    try {
      await api.fetchTranscript(source, language);
      toast.add({ title: "The new transcript is saved", description: source.title });
    } catch (error) {
      toast.add({
        title: source.hasCopy ? "The old transcript stays" : "No transcript came",
        description: error instanceof Error ? error.message : String(error),
      });
    }
    setBusy(false);
  };
  if (busy)
    return (
      <Button loading loadingText="Fetching…">
        Fetch again
      </Button>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger chevron>
        <ArrowsClockwiseIcon />
        {source.hasCopy ? "Fetch transcript again" : "Fetch transcript"}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {LANGUAGES.map(([language, name]) => (
          <DropdownMenuItem key={language} onClick={() => void fetchIn(language)}>
            {name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
