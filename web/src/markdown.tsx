import DOMPurify from "dompurify";
import { Marked } from "marked";
import remend from "remend";
import { useMemo } from "react";
import { resolveLanguage, tokenize } from "@/components/ui/code-block";
import { Prose } from "@/components/ui/prose";
import { useSmoothText } from "@/components/ui/streaming-text";

// Answers and saved pages both contain text from the web, so nothing reaches the page unsanitized.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Token colors live in main.css, under the same names stealth.pm's code block uses. */
const marked = new Marked({
  renderer: {
    code({ text, lang }) {
      const language = resolveLanguage(lang);
      const lines = tokenize(text, language).map((line) =>
        line.map((t) => `<span class="sh-${t.type}">${escapeHtml(t.value)}</span>`).join(""),
      );
      const label = language.id === "plaintext" ? "" : ` data-language="${language.label}"`;
      return `<pre${label}><code>${lines.join("\n")}\n</code></pre>`;
    },
  },
});

/** Answers mark what matters. Saved pages do not, because some of them put half their text in bold. */
export function Markdown({ text, plain = false }: { text: string; plain?: boolean }) {
  const html = useMemo(
    () =>
      DOMPurify.sanitize(marked.parse(text, { async: false }), {
        FORBID_TAGS: ["style", "form", "input", "button"],
        FORBID_ATTR: ["style"],
      }),
    [text],
  );
  return <Prose size="lg" html={html} className={plain ? "reading" : "reading marked"} />;
}

/** An answer that is still being written. Half-finished bold, code and links are closed so no symbols flash. */
export function GrowingMarkdown({ text }: { text: string }) {
  return <Markdown text={remend(useSmoothText(text))} />;
}
