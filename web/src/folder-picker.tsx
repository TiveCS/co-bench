import { Combobox } from "@base-ui/react/combobox";
import { useState } from "react";
import { MAX_FOLDER, tidyFolder } from "../../shared/folders.ts";
import {
  hasWords,
  SearchListItem,
  SearchListItems,
  SearchListPopup,
  wordsOf,
} from "./search-list.tsx";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Picks the folder for several sources at once, or names a new one. */
export function FolderPicker({
  folders,
  onPick,
  children,
}: {
  folders: string[];
  onPick: (folder: string) => void;
  /** The button that opens it. */
  children: React.ReactElement;
}) {
  const [query, setQuery] = useState("");
  const written = tidyFolder(query) ?? "";
  const found = folders.filter((f) => hasWords(f, wordsOf(query)));
  const isNew = written !== "" && !folders.some((f) => same(f, written));
  return (
    <Combobox.Root<string>
      items={isNew ? [...folders, written] : folders}
      filteredItems={isNew ? [...found, written] : found}
      value={null}
      onValueChange={(folder) => folder && onPick(folder)}
      inputValue={query}
      onInputValueChange={(next) => setQuery(next.slice(0, MAX_FOLDER))}
      onOpenChange={(open) => open && setQuery("")}
      autoHighlight
    >
      <Combobox.Trigger render={children} />
      <SearchListPopup
        label="Move to a folder"
        searchLabel="Find or name a folder"
        placeholder="Find or name a folder"
        side="bottom"
        align="start"
      >
        <SearchListItems<string> empty="No folders yet. Type a name to make one.">
          {(name) => (
            <SearchListItem key={name} value={name}>
              <span className="block truncate text-[14px] font-medium">
                {isNew && name === written ? `Create “${name}”` : name}
              </span>
            </SearchListItem>
          )}
        </SearchListItems>
      </SearchListPopup>
    </Combobox.Root>
  );
}
