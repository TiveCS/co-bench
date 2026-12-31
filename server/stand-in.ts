import { setTimeout as wait } from "node:timers/promises";
import { EFFORTS } from "../shared/types.ts";
import type { Agent } from "./agent.ts";
import type { Reader } from "./reader.ts";
import type { Fetcher } from "./skills.ts";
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
    labels: ["Beginner"],
    folder: "Hands",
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
    labels: ["Japanese"],
    folder: "hands",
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

const sampleSkill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\nSample instructions.\n`;

export const standInFetcher: Fetcher = (repo) =>
  new Bun.Archive({
    [`${repo}/skills/quiz-me/SKILL.md`]: sampleSkill(
      "quiz-me",
      "Ask me five questions about a topic.",
    ),
    [`${repo}/skills/pose-sheet/SKILL.md`]: sampleSkill(
      "pose-sheet",
      "Make a sheet of poses to copy.",
    ),
    [`${repo}/skills/pose-sheet/draw.py`]: "print()",
    [`${repo}/.claude-plugin/marketplace.json`]: JSON.stringify({
      plugins: [
        {
          name: "Study tools",
          description: "Flash cards and a weekly plan.",
          source: { source: "github", repo: "sample/study" },
        },
      ],
    }),
  }).bytes();

const DOCKERFILE = `# Build the app, then keep only what it needs to run.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
RUN dotnet publish -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
ENTRYPOINT ["dotnet", "CloudApi.dll"]`;

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

export const standIn = (pause = 700): Agent => ({
  login: async () => ({
    models: [
      {
        id: "default",
        name: "Default",
        description: "Currently Sonnet 5.6",
        efforts: [...EFFORTS],
      },
      {
        id: "opus",
        name: "Opus",
        description: "Opus 5.6 · For complex work",
        efforts: [...EFFORTS],
      },
      { id: "haiku", name: "Haiku", description: "Haiku 5.5 · Fastest", efforts: [] },
    ],
    ok: true,
    standIn: true,
    account: {
      provider: "Claude",
      email: "sample@example.com",
      organization: null,
      plan: "pro",
      limits: [
        { label: "5 hours", usedPercent: 42, resetsAt: inHours(2) },
        { label: "Week", usedPercent: 83, resetsAt: inHours(70) },
      ],
      extraUsage: false,
    },
  }),
  async ask({
    question,
    skill,
    attachments,
    choice,
    tools,
    profile,
    signal,
    onStep,
    onText,
    onUsage,
  }) {
    const step = () => wait(pause, undefined, { signal });
    const write = async (answer: string) => {
      for (const { index } of answer.matchAll(/\s/g)) {
        onText(answer.slice(0, index));
        await wait(pause / 12, undefined, { signal });
      }
      return answer;
    };
    if (skill) {
      onStep({ kind: "web", detail: question });
      await step();
      tools.saveNote({
        title: `Research: ${question}`,
        reason: "The findings, with a link for each claim.",
        labels: ["Research"],
        folder: "Hands",
        text: `# ${question}\n\nStart with boxes.`,
      });
      return write(`I used ${skill}. Start with boxes. I am fairly sure.`);
    }
    if (/dockerfile/i.test(question)) {
      await step();
      const code = `\`\`\`dockerfile\n${DOCKERFILE}\n\`\`\``;
      tools.saveNote({
        title: "Dockerfile for a .NET API",
        reason: "Copy it when you start a new API.",
        labels: ["Docker"],
        folder: "Docker",
        text: code,
      });
      return write(
        `Put this in a file named \`Dockerfile\`:\n\n${code}\n\nThen run:\n\n\`\`\`bash\ndocker build -t cloud-api . # the dot matters\n\`\`\``,
      );
    }
    if (/^i am /i.test(question)) {
      await step();
      profile.remember({ topic: "Work", text: question, everywhere: true });
      profile.remember({ topic: "Level", text: "Beginner", everywhere: false });
      return write(
        "Good to know. You won't have to tell me again. In an empty folder, run:\n\n```sh\ndotnet new webapi -n CloudApi\n```\n\nThen add a `Dockerfile`.",
      );
    }
    const found = tools.search(question);
    const model = { opus: "claude-opus-5-6", haiku: "claude-haiku-5-5" }[choice.model ?? ""];
    const usage = { model: model ?? "claude-sonnet-5-6", effort: choice.effort ?? "medium" };
    onUsage({ ...usage, tokens: null });
    if (attachments.length) {
      await step();
      const goal = /goal/i.test(question) && attachments.find((a) => a.kind === "image");
      if (goal)
        await tools.saveFile({
          id: goal.id,
          title: "Goal: anime portrait",
          reason: "Compare your own drawings with it.",
          labels: ["Goal"],
          folder: "My goal",
          text: "A sample picture.",
        });
      onUsage({ ...usage, tokens: { read: 5_400, cached: 3_000, written: 90 } });
      return write(`I got ${attachments.map((a) => `${a.name} (${a.kind})`).join(", ")}.`);
    }
    await step();
    if (found.startsWith("[")) {
      tools.show([JSON.parse(found)[0].id]);
      onUsage({ ...usage, tokens: { read: 9_200, cached: 8_100, written: 140 } });
      return write("This is the one you described.");
    }
    onStep({ kind: "web", detail: question });
    await step();
    for (const { url, title, reason, labels, folder } of PAGES) {
      await tools.save({ url, title, reason, labels, folder });
      await step();
    }
    onUsage({ ...usage, tokens: { read: 48_300, cached: 31_000, written: 1_250 } });
    return write(
      "Start with the first one. **A hand is one flat box with small boxes on top.**\n\nTry it now: draw the palm box three times, then add the fingers.",
    );
  },
});
