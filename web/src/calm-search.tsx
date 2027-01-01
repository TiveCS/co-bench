import { useEffect, useRef, useState } from "react";
import { SearchField, type SearchFieldProps } from "@/components/ui/search-field";

/** Long enough to skip the keys in the middle of a word, and too short to notice. */
const PAUSE = 150;

/** A search field that passes its words on when the typing pauses, so a long list below it is not drawn again on every key. */
export function CalmSearch({
  value,
  onValueChange,
  ...rest
}: Omit<SearchFieldProps, "value" | "defaultValue" | "onValueChange"> & {
  value: string;
  onValueChange: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  const [passed, setPassed] = useState(value);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  // It was changed from outside, such as by "Clear".
  if (value !== passed) {
    setPassed(value);
    setText(value);
  }
  return (
    <SearchField
      {...rest}
      value={text}
      onValueChange={(next) => {
        setText(next);
        clearTimeout(wait.current);
        const pass = () => {
          setPassed(next);
          onValueChange(next);
        };
        // An emptied field shows everything again at once.
        if (next.trim()) wait.current = setTimeout(pass, PAUSE);
        else pass();
      }}
    />
  );
}
