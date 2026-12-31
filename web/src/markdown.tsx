import DOMPurify from "dompurify";
import { marked } from "marked";
import remend from "remend";
import { useMemo } from "react";
import { Prose } from "@/components/ui/prose";
import { useSmoothText } from "@/components/ui/streaming-text";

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

/** An answer that is still being written. Half-finished bold, code and links are closed so no symbols flash. */
export function GrowingMarkdown({ text }: { text: string }) {
  return <Markdown text={remend(useSmoothText(text))} />;
}
