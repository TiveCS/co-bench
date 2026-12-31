import { setTimeout as wait } from "node:timers/promises";
import type { Agent } from "./agent.ts";
import type { Reader } from "./reader.ts";
import type { Image } from "./store.ts";

// Takes Claude's place so the whole app can be tried and tested without a login or the internet.
// It uses the same library tools, so only the thinking and the web are pretend.

const picture = (color: string, shapes: string): Image => ({
  type: "image/svg+xml",
  bytes: new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="${color}"/><g fill="#fff" stroke="#16181d" stroke-width="4" stroke-linejoin="round">${shapes}</g></svg>`,
  ),
});

const PAGES = [
  {
    url: "https://example.com/box-hands",
    title: "Hands built from boxes",
    reason: "You start from boxes, so no anatomy is needed.",
    labels: ["Hands"],
    kind: "video" as const,
    text: "[0:00] Start with one flat box for the palm.\n\n[2:10] Add four short boxes for the fingers. The middle one is the longest.\n\n[4:30] The thumb starts low, on the side of the palm.",
    image: picture(
      "#fff3d6",
      '<path d="M110 90h90v80h-90z"/><path d="M112 40h18v48h-18zM134 28h18v60h-18zM156 34h18v54h-18zM178 48h18v40h-18z"/><path d="M200 120l34-22 10 16-44 30z"/>',
    ),
  },
  {
    url: "https://example.com/manga-hands-ja",
    title: "漫画の手の描き方",
    reason: "One picture per step, so you can follow it without reading much.",
    labels: ["Hands", "Japanese"],
    kind: "page" as const,
    text: "## 手の描き方\n\n漫画の手は、まず**大きな箱**を描きます。\n\n1. 手のひらを四角で描く\n2. 指を四本たす\n3. 親指を横からたす\n",
    image: picture(
      "#e3ecff",
      '<circle cx="90" cy="100" r="44"/><rect x="160" y="60" width="100" height="80" rx="14"/>',
    ),
  },
];

export const standInReader: Reader = async (url) => {
  const page = PAGES.find((p) => p.url === url);
  if (!page) throw new Error("The stand-in only knows its sample pages.");
  return { kind: page.kind, text: page.text, image: page.image };
};

export const standIn = (pause = 700): Agent => ({
  login: async () => ({ ok: true, mode: "stand-in" }),
  async ask({ question, tools, signal, onStep }) {
    const step = () => wait(pause, undefined, { signal });
    const found = tools.search(question);
    await step();
    if (found.startsWith("[")) {
      tools.show([JSON.parse(found)[0].id]);
      return "This is the one you described.";
    }
    onStep({ kind: "web", detail: question });
    await step();
    for (const { url, title, reason, labels } of PAGES) {
      await tools.save({ url, title, reason, labels });
      await step();
    }
    return "Start with the first one. **A hand is one flat box with small boxes on top.**\n\nTry it now: draw the palm box three times, then add the fingers.";
  },
});
