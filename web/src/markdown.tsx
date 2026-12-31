import DOMPurify from "dompurify";
import { marked } from "marked";
import { useMemo } from "react";
import { Prose } from "@/components/ui/prose";

// Answers and saved pages both contain text from the web, so nothing reaches the page unsanitized.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

export function Markdown({ text }: { text: string }) {
  const html = useMemo(
    () =>
      DOMPurify.sanitize(marked.parse(text, { async: false }), {
        FORBID_TAGS: ["style", "form", "input", "button"],
        FORBID_ATTR: ["style"],
      }),
    [text],
  );
  return <Prose size="lg" html={html} />;
}
