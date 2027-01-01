import { setTimeout as wait } from "node:timers/promises";
import { isGemini, EFFORTS } from "../shared/types.ts";
import type { ModelOption } from "../shared/types.ts";
import type { Card } from "../shared/cards.ts";
import type { JobInput } from "../shared/jobs.ts";
import { type PlanInput, tasksOf } from "../shared/plans.ts";
import { type Agent, AgentError, type GeminiAccount, LimitError } from "./agent.ts";
import { ExercisesInput, type ItemInput } from "../shared/exercises.ts";
import { Gone, type Look, type Reader, Unreadable } from "./reader.ts";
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

/** One of each kind, so every way to answer can be tried. */
const QUIZ: ItemInput[] = [
  {
    skill: "て-form of む verbs",
    task: "Turn it into the て-form",
    text: "飲みます",
    hint: "のみます, to drink",
    answer: {
      by: "write",
      fields: ["Your answer"],
      right: ["飲んで", "のんで"],
      wrong: [
        {
          answer: "飲みて",
          why: "You added て to the ます form. That works for 食べます, not here.",
        },
      ],
    },
    solution: "飲んで. Verbs that end in む, ぶ or ぬ take んで.",
  },
  {
    skill: "ます form of う verbs",
    task: "Fix the mistake",
    hint: "It should say: I met a friend yesterday.",
    answer: {
      by: "fix",
      parts: ["昨日、", "友達に", "会うました"],
      wrong: 3,
      right: ["会いました", "あいました"],
    },
    solution: "会いました. Before ました, 会う becomes 会い.",
  },
  {
    skill: "Write 右",
    task: "Write the kanji for right, as in the right side",
    hint: "みぎ",
    answer: { by: "draw", character: "右" },
    solution: "右. The short slanted stroke comes first. In 左 it is the other way around.",
  },
  {
    skill: "は or が",
    task: "Which one fits?",
    text: "「誰が来ましたか。」\n「田中さん ＿ 来ました。」",
    answer: { by: "pick", options: ["は", "が"], right: "が" },
    solution: "が. The question asks who, so the answer is new information.",
  },
  {
    skill: "Saying sorry to a friend and to a boss",
    task: "You will be 10 minutes late. Tell both",
    answer: { by: "write", fields: ["To a friend", "To your boss"] },
    solution: "Friend: ごめん、10分遅れる。 Boss: 申し訳ありません。10分遅れます。",
  },
  {
    skill: "Talking in a shop",
    task: "You buy a lunch box. Answer the clerk",
    answer: {
      by: "talk",
      who: "Clerk",
      lines: ["お弁当、温めますか。", "袋はご利用になりますか。"],
    },
    solution: "はい、お願いします。 or いいえ、大丈夫です。",
  },
  {
    skill: "〜たことがある and 〜ので",
    task: "Write 4 sentences about a trip",
    answer: {
      by: "write",
      long: true,
      fields: ["Your text"],
      mustUse: [
        { name: "〜たことがある", forms: ["たことがあ", "だことがあ"] },
        { name: "〜ので", forms: ["ので"] },
      ],
    },
    solution: "京都に行ったことがあります。雨だったので、傘を買いました。",
  },
  {
    skill: "Boxes in perspective",
    task: "Draw a box, seen from above",
    answer: { by: "draw" },
    solution: "Three edges meet in the corner that is closest to you.",
  },
];

const LOG: [string, string, number, string, string, boolean, string?][] = [
  ["Fists from the front", "2026-12-20", 25, "Hands", "Hard", false],
  ["Boxes in a row", "2026-12-22", 15, "Boxes", "Okay", true],
  ["Open hand", "2026-12-24", 35, "Hands", "Hard", false, "https://example.com/box-hands"],
  ["Face, three quarters", "2026-12-27", 40, "Faces", "Hard", true],
  ["Boxes that turn", "2026-12-29", 20, "Boxes", "Easy", true],
  ["Hand with a cup", "2026-12-31", 45, "Hands", "Okay", true],
];

const EXTRA = [
  {
    url: "https://example.com/thumbs",
    title: "Why thumbs look wrong",
    reason: "Fixes the part most beginners get wrong.",
  },
  {
    url: "https://example.com/gone",
    title: "Hands from every angle",
    reason: "More angles once the boxes feel easy.",
  },
];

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
    text: "## 手の描き方\n\n漫画の手は、まず**大きな箱**を描きます。\n\n![手のひら](picture:1)\n\n1. 手のひらを四角で描く\n2. 指を四本たす\n3. 親指を横からたす\n\n![指](picture:2)\n",
    pictures: [
      { caption: "手のひら", shapes: '<path d="M110 50h100v110h-100z"/>' },
      {
        caption: "指",
        shapes: '<path d="M110 90h100v80h-100z"/><path d="M112 30h20v58h-20zM138 20h20v68h-20z"/>',
      },
    ].map(({ caption, shapes }) => ({
      caption,
      width: 320,
      height: 200,
      ...picture("#e3ecff", shapes),
    })),
    image: picture(
      "#e3ecff",
      '<circle cx="90" cy="100" r="44"/><rect x="160" y="60" width="100" height="80" rx="14"/>',
    ),
  },
];

export const standInReader: Reader = async (url) => {
  if (url === EXTRA[0]!.url)
    return { kind: "page", text: "The thumb starts at the wrist.", image: null };
  const page = PAGES.find((p) => p.url === url);
  if (!page) throw new Error("The stand-in only knows its sample pages.");
  return { kind: page.kind, text: page.text, image: page.image, pictures: page.pictures };
};

const sampleJob = (
  [slug, title, company]: [string, string, string],
  why: string,
  more: Partial<JobInput> = {},
): JobInput => ({
  url: `https://example.com/jobs/${slug}`,
  title,
  company,
  place: "Tokyo",
  remote: "hybrid",
  pay: null,
  language: "Japanese N3",
  visa: true,
  skills: ["TypeScript", "SQL"],
  fit: "strong",
  experience: "2+ years of building web services",
  gaps: [],
  why,
  ...more,
});
const yen = (min: number, max: number | null) => ({
  min: min * 1e6,
  max: max && max * 1e6,
  currency: "JPY",
  per: "year" as const,
});
const JOBS = [
  sampleJob(
    ["backend-hoshi", "Backend developer", "Hoshi Pay"],
    "You know everything they require, and they hire from abroad.",
    {
      pay: yen(6, 8),
      gaps: [{ name: "AWS", asks: "Some work with AWS", has: null, required: false, learn: true }],
    },
  ),
  sampleJob(
    ["platform-kumo", "Platform engineer", "Kumo Cloud"],
    "They take people without cloud work and teach it in the first months.",
    {
      pay: yen(7, 9),
      remote: "remote",
      gaps: [
        {
          name: "Kubernetes",
          asks: "Kubernetes or another container platform",
          has: null,
          required: false,
          learn: true,
        },
      ],
    },
  ),
  sampleJob(
    ["api-midori", "API developer", "Midori Travel"],
    "Small team, and your years of work are what they ask for.",
    { place: "Osaka", language: "No Japanese needed" },
  ),
  sampleJob(
    ["go-sora", "Go developer", "Sora Games"],
    "They want Go, but accept people who know another typed language well.",
    {
      fit: "try",
      pay: yen(5, null),
      gaps: [
        {
          name: "Go",
          asks: "1+ year of Go, or 3+ of another typed language",
          has: "Python, about 3 years",
          required: true,
          learn: true,
        },
      ],
    },
  ),
  sampleJob(
    ["cloud-tetsu", "Cloud developer for a very old railway booking system", "Tetsu Rail Systems"],
    "The work fits, but two years with AWS are a must.",
    {
      fit: "try",
      remote: "office",
      language: "Japanese N2",
      visa: null,
      gaps: [
        { name: "AWS", asks: "2+ years with AWS", has: null, required: true, learn: true },
        {
          name: "Japanese N2",
          asks: "N2, for talks with the railway",
          has: "About N4",
          required: true,
          learn: true,
        },
      ],
    },
  ),
  sampleJob(
    ["lead-yama", "Lead architect", "Yama Bank"],
    "They require ten years and fluent Japanese.",
    {
      fit: "no",
      pay: yen(12, 15),
      gaps: [
        { name: "AWS", asks: "2+ years with AWS", has: null, required: true, learn: true },
        {
          name: "Years of work",
          asks: "10+ years, 5 of them leading a team",
          has: "About 3 years",
          required: true,
          learn: false,
        },
      ],
    },
  ),
];

/** The page of the last job names nobody, and "closed" pages are gone. */
export const standInLook: Look = async (url) => {
  if (url.includes("closed")) throw new Gone("There is no page at this address.");
  if (url.includes("members-only")) throw new Unreadable("The page answered with error 403.");
  if (PAGES.some((p) => p.url === url)) return null;
  return url.endsWith("api-midori") ? "Our careers" : JOBS.map((j) => j.company).join(" ");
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

const box = (fingers: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><g fill="#fff3d6" stroke="#16181d" stroke-width="3" stroke-linejoin="round"><path d="M110 90h90v90h-90z"/>${fingers}</g></svg>`;

const SAMPLE_CARDS: { when: RegExp; say: string; card: Card }[] = [
  {
    when: /^show me/i,
    say: "A hand is **one flat box with small boxes on top**. Draw each step before you open the next.",
    card: {
      kind: "steps",
      title: "Hand from boxes",
      purpose: {
        trains: "Seeing big shapes first",
        usedFor: "Hands that keep the right size when your character holds something",
        ignore: "Shaky lines",
      },
      steps: [
        { title: "Draw one flat box", text: "This is the palm.", drawing: box("") },
        {
          title: "Add four short boxes",
          text: "The middle one is the longest.",
          drawing: box('<path d="M112 46h18v44h-18zM134 34h18v56h-18zM156 40h18v50h-18z"/>'),
        },
        { title: "Send a photo", text: "Run this first:\n\n```bash\necho ready\n```" },
      ],
    },
  },
  {
    when: /path/i,
    say: "You are at boxes. Tap a stop to see why it matters.",
    card: {
      kind: "map",
      title: "Path to your goal",
      parts: [
        {
          id: "a",
          name: "Lines",
          hint: "Done",
          about: "Steady lines help everything.",
          here: false,
          icon: "pencil",
        },
        {
          id: "b",
          name: "Boxes",
          hint: "You are here",
          about: "A box shows depth.",
          here: true,
          icon: "folder",
        },
        {
          id: "c",
          name: "Heads",
          hint: "Next",
          about: "Your goal is a face.",
          here: false,
          icon: "user",
        },
        {
          id: "d",
          name: "Poses",
          hint: "Next",
          about: "One curved line.",
          here: false,
          icon: "star",
        },
        {
          id: "e",
          name: "Your goal",
          hint: "Finish",
          about: "A full character.",
          here: false,
          icon: "flag",
        },
      ],
      links: ["ab", "bc", "bd", "ce", "de"].map((l) => ({ from: l[0]!, to: l[1]! })),
    },
  },
  {
    when: /tablet/i,
    say: "**Start on paper.** You can begin today.",
    card: {
      kind: "comparison",
      title: "Paper or tablet",
      options: ["Paper", "Tablet"],
      pick: "Paper",
      points: [
        { name: "Cost", values: ["Almost nothing", "A tablet and an app"] },
        { name: "Undo", values: ["No, so you learn to plan lines", "Yes, easy to overuse"] },
      ],
      note: "Most beginner tablets have no screen.",
    },
  },
  {
    when: /^plan my week/i,
    say: "Two quick questions first.",
    card: {
      kind: "questions",
      questions: [
        {
          text: "How much time do you have?",
          several: false,
          options: [
            { name: "15 minutes", hint: "One small exercise" },
            { name: "1 hour", hint: "Exercise, then fun" },
          ],
        },
        {
          text: "What do you want first?",
          several: true,
          options: [
            { name: "Clean lines", hint: "" },
            { name: "A character", hint: "" },
          ],
        },
      ],
    },
  },
  {
    when: /^interview$/,
    say: "Tell me a little, so I can fit this space to you. Skip what you like.",
    card: {
      kind: "questions",
      questions: [
        {
          text: "What do you want to be able to do?",
          several: false,
          options: [
            { name: "Draw my own anime character", hint: "" },
            { name: "Copy a picture I like", hint: "" },
          ],
        },
        {
          text: "What can you do today?",
          several: false,
          options: [
            { name: "I have never tried", hint: "" },
            { name: "I can copy a picture", hint: "" },
          ],
        },
      ],
    },
  },
];

const GUESS: Card = {
  kind: "questions",
  questions: [
    {
      text: "What do you want from this Coffee shops space?",
      several: false,
      options: [
        { name: "See if I could open one", hint: "You told me you want your own shop one day" },
        { name: "Know who I would compete with", hint: "Then I start with the shops near you" },
        { name: "Find out what people pay", hint: "Then I start with menus and reviews" },
      ],
      pick: ["See if I could open one"],
    },
  ],
};
const SECOND_ROUND: Card = {
  kind: "questions",
  questions: [
    {
      text: "Paper or a screen?",
      several: false,
      options: [
        { name: "Paper", hint: "You can start today, and it teaches you to plan each line" },
        { name: "Tablet", hint: "Easy to undo, but one more thing to learn" },
      ],
      pick: ["Paper"],
    },
    {
      text: "What should the picture show?",
      several: true,
      options: [
        { name: "A face", hint: "" },
        { name: "A full body", hint: "" },
      ],
    },
  ],
};
const CHECK: Card = {
  kind: "questions",
  questions: [
    {
      text: "Did I get you right?",
      several: false,
      options: [
        { name: "Yes, make my roadmap", hint: "" },
        { name: "Not quite", hint: "Write below what to change" },
      ],
    },
  ],
};

const PLAN: PlanInput = {
  learning: true,
  goal: "Draw my own anime character",
  stages: [
    {
      name: "Lines and boxes",
      result: "You can draw a box from any side.",
      tasks: [
        {
          title: "Draw 20 straight lines",
          how: "Use your whole arm, not your wrist. Good enough when half of them look straight.",
          purpose: {
            trains: "Hand control",
            usedFor: "Clean outlines for hair and clothes",
          },
          minutes: 10,
        },
        {
          title: "Draw 10 boxes from different sides",
          how: "Copy a real box, such as a phone case. Good enough when it looks solid.",
          minutes: 15,
        },
      ],
    },
    {
      name: "Heads",
      result: "You can draw a simple head from the front and the side.",
      tasks: [
        {
          title: "Draw 5 heads from the front",
          how: "Start with a circle, then add the jaw. Good enough when both eyes sit on one line.",
          minutes: 20,
        },
      ],
    },
    {
      name: "Your character",
      result: "You have one finished character.",
      tasks: [
        {
          title: "Draw your character standing",
          how: "Use boxes first, then clothes. Send me a photo when you are done.",
          minutes: 60,
        },
      ],
    },
  ],
};

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const moving = (): PlanInput => ({
  goal: "Move to a new flat",
  learning: false,
  stages: [
    {
      name: "Paperwork",
      tasks: [
        {
          title: "Send proof of income",
          day: inDays(-1),
          how: "The last three payslips, as one PDF.",
        },
        { title: "Sign the contract", day: inDays(5), wait: "the owner sends it" },
      ],
    },
    {
      name: "The move",
      tasks: [
        { title: "Compare three moving firms", day: inDays(9) },
        { title: "Pack the kitchen last" },
      ],
    },
  ],
});

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

const badBox = (sides: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><path d="M60 70h100v100H60z${sides}" fill="none" stroke="#222" stroke-width="4"/></svg>`;
const UNCLEAR: Card = {
  kind: "questions",
  questions: [
    {
      text: "Which one looks most like yours?",
      several: false,
      photo: true,
      options: [
        {
          name: "The back is too small",
          hint: "",
          drawing: badBox("M60 70l90-30h50v60l-40 70M160 70l40-30"),
        },
        {
          name: "It looks flat",
          hint: "",
          drawing: badBox("M60 70l12-10h100v100l-12 10M160 70l12-10"),
        },
        { name: "I am not sure", hint: "Then we try something smaller" },
      ],
    },
  ],
};

/** Every code signs in, except "wrong". */
function pretendGoogle(): GeminiAccount {
  let signedIn = true;
  return {
    status: async () =>
      signedIn
        ? { state: "ok", canSignOut: true, models: GEMINI_MODELS }
        : { state: "signed-out", reason: "Gemini is not signed in to Google." },
    listen: async (file, question) => {
      if (!signedIn) throw new AgentError("Gemini is not signed in to Google.");
      return `At 0:01 I hear one steady note in ${file.name}. You asked: ${question}`;
    },
    limits: async () =>
      signedIn
        ? [
            { label: "5 hours", usedPercent: 12, resetsAt: inHours(3) },
            { label: "Week", usedPercent: 64, resetsAt: inHours(90) },
          ]
        : null,
    startSignIn: async () => "https://accounts.google.com/",
    finishSignIn: async (code) => {
      if (code === "wrong")
        throw new AgentError(
          "Google did not accept that code. Open Google again and copy the new one.",
        );
      signedIn = true;
    },
    signOut: async () => {
      signedIn = false;
    },
  };
}

const GEMINI_MODELS: ModelOption[] = [
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    description: "",
    efforts: ["low", "medium", "high", "xhigh"],
  },
  {
    id: "gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    description: "",
    efforts: ["low", "medium", "high"],
  },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    description: "",
    efforts: ["medium", "high"],
  },
];

export const standIn = (pause = 700): Agent => ({
  login: async () => ({
    models: [
      {
        id: "default",
        name: "Default",
        description: "Currently Opus 5.6",
        efforts: [...EFFORTS],
      },
      {
        id: "sonnet",
        name: "Sonnet",
        description: "Sonnet 5.6 · For everyday tasks",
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
  gemini: pretendGoogle(),
  judge: async (_rules, text) => {
    const page = (claim: string, word: string) =>
      text
        .slice(0, text.indexOf(claim))
        .split("\n")
        .flatMap((line) => line.split(/(?<=\.) /))
        .findLast((line) => line.toLowerCase().includes(word)) ?? "";
    return JSON.stringify(
      [...text.matchAll(/^(\d+)\. ([A-Z].*)$/gm)].map(([line, n, claim = ""]) =>
        claim.includes("cures")
          ? { n: Number(n), found: "no", words: "", why: "It is about hands, not about lines." }
          : claim.includes("always")
            ? {
                n: Number(n),
                found: "partly",
                words: page(line, "thumb"),
                why: "It does not say always.",
              }
            : {
                n: Number(n),
                found: "yes",
                words: page(line, claim.includes("longest") ? "longest" : "flat box"),
                why: "",
              },
      ),
    );
  },
  async ask({
    role,
    alone,
    desk,
    jobs,
    claims,
    tables,
    listen,
    question,
    skill,
    space,
    attachments,
    about,
    choice,
    history,
    tools,
    profile,
    signal,
    onStep,
    onText,
    onUsage,
  }) {
    const step = () => wait(pause, undefined, { signal });
    const plans = () => tools.plans();
    const write = async (answer: string) => {
      for (const { index } of answer.matchAll(/\s/g)) {
        onText(answer.slice(0, index));
        await wait(pause / 12, undefined, { signal });
      }
      return answer;
    };
    if (role === "worker") {
      const runsOn = {
        model: isGemini(choice.model) ? choice.model! : "claude-sonnet-5-6",
        effort: choice.effort,
      };
      onUsage({ ...runsOn, tokens: null });
      onStep({ kind: "web", detail: question });
      for (let i = 0; i < 6; i++) await step();
      if (question.includes("broken")) throw new AgentError("Your Claude plan's limit is reached.");
      if (skill === "job-research") {
        await jobs.save(JOBS);
        return "Six jobs. The best one is **Backend developer at Hoshi Pay**.";
      }
      const { url, title, reason, labels, folder } = PAGES[0]!;
      await tools.save({ url, title, reason, labels, folder });
      if (question.includes("widely"))
        await claims.check([
          { text: "Start with one flat box for the palm.", source: url },
          { text: `The thumb always starts low when you look at ${question}`, source: url },
        ]);
      for (let i = 0; i < 6; i++) await step();
      onUsage({
        ...runsOn,
        tokens: { read: 41_000, cached: 30_000, written: 900 },
      });
      return "Most teachers start with **one flat box** for the palm.";
    }
    if (isGemini(choice.model) && !question.startsWith("Look into ")) {
      const gemini = { model: choice.model!, effort: choice.effort ?? "high" };
      onUsage({ ...gemini, tokens: null });
      await step();
      if (question.includes("everything is used up"))
        throw new LimitError("Your Google plan's limit for Gemini is reached.", inHours(3));
      onUsage({ ...gemini, tokens: { read: 12_000, cached: 8_000, written: 300 } });
      const before = history.filter((t) => t.answer).at(-1)?.question;
      return write(`Gemini here. ${before ? `Before this you asked "${before}".` : "Hello."}`);
    }
    if (question.includes("used up")) {
      await step();
      throw new LimitError(
        "Your Claude plan's limit is reached.",
        question.includes("for a moment") ? new Date(Date.now() + 5_000).toISOString() : inHours(2),
      );
    }
    if (question.startsWith("This message is from Co-Bench")) {
      await step();
      if (alone) {
        if (question.includes("fails")) throw new AgentError("Claude did not answer in time.");
        if (question.includes("asks back")) tools.card(CHECK);
        return write("Your practice for today: **draw five boxes**, about 5 minutes.");
      }
      if (question.includes("Six jobs"))
        return write(
          "Six new jobs. Start with **Backend developer at Hoshi Pay**, because you know everything they require.",
        );
      tools.show([JSON.parse(tools.search("hand"))[0].id]);
      return write("Most teachers start with **one flat box**. I would do the same.");
    }
    if (question.startsWith("From now on ")) {
      const rule = question.slice(12);
      profile.setRules([profile.rules(), rule].filter(Boolean).join("\n"));
      return write(`I will ${rule}`);
    }
    if (question === "Practice with me every morning") {
      jobs.schedule({
        title: "Morning practice",
        brief: "Give me one short drawing practice. Build on the last one.",
        skill: null,
        when: { every: "week", days: [1, 2, 3, 4, 5, 6, 7], time: "08:00" },
        background: false,
        paused: false,
      });
      return write("Done. It is here every morning at 08:00.");
    }
    if (/jobs/i.test(question) && /every/i.test(question)) {
      await step();
      jobs.schedule({
        title: "Backend jobs in Japan",
        brief: "Find backend jobs in Japan for someone with three years of work.",
        skill: "job-research",
        when: { every: "week", days: [1], time: "07:00" },
        background: true,
        paused: false,
      });
      return write("I look every Monday at 07:00. Press **Run now** to start today.");
    }
    if (question === "Keep a log of my drawing") {
      await step();
      tables.make(
        "Drawing log",
        [
          { name: "What", kind: "text" },
          { name: "Day", kind: "day" },
          { name: "Minutes", kind: "number", unit: "min" },
          { name: "Kind", kind: "choice", choices: ["Hands", "Faces", "Boxes"] },
          { name: "Felt", kind: "choice", choices: ["Hard", "Okay", "Easy"], mine: true },
          { name: "Keep", kind: "tick" },
          { name: "Lesson", kind: "link" },
        ],
        LOG.map(([What, Day, Minutes, Kind, Felt, Keep, Lesson = null]) => ({
          What,
          Day,
          Minutes,
          Kind,
          Felt,
          Keep,
          Lesson,
        })),
      );
      return write("Here it is. Tell me what you drew, and I add it.");
    }
    if (question.startsWith("Log ")) {
      await step();
      const [, id = ""] = tables.outline().match(/"Drawing log", id (\S+),/) ?? [];
      tables.change({
        id,
        rows: [
          { cells: { What: "Face from below", Day: "2027-01-01", Minutes: 30, Kind: "Faces" } },
        ],
      });
      if (question.includes("chart")) tables.show(id, { number: "Minutes", by: "Kind" });
      if (question.includes("days")) tables.show(id, { number: "Minutes", by: "Day" });
      return write("Added. I left **Felt** empty, because only you know that.");
    }
    if (question.startsWith("Look widely into ")) {
      if (!desk) return write("I looked into it here, because workers are off.");
      const parts = question.replace("Look widely into ", "").split(" and ");
      for (const part of parts)
        desk.start({ title: part, brief: `widely: ${part}`, skill: null, team: "Hands" });
      return write(`I am having ${parts.length} parts looked up.`);
    }
    if (question.startsWith("Is it true")) {
      await step();
      const [video, page] = PAGES;
      tools.show([]);
      await claims.check([
        { text: "The middle finger is the longest.", source: video!.url },
        { text: "The thumb always starts low on the palm.", source: video!.url },
        { text: "Box drawing cures shaky lines.", source: page!.url },
        { text: "Boxes are taught in most schools.", source: "https://example.com/members-only" },
      ]);
      if (question.includes("note"))
        tools.saveNote(
          {
            title: "What is true about hands",
            reason: "Look here when you are not sure.",
            labels: [],
            folder: "Hands",
            text: `The middle finger is the longest ([video](${video!.url})).`,
          },
          claims.all,
        );
      return write("Yes, the middle finger is the longest. The rest is not that sure.");
    }
    if (question.startsWith("Look into ")) {
      const title = question.replace("Look into ", "");
      if (!desk) return write("I looked into it here, because workers are off.");
      await step();
      for (const part of title.split(" and "))
        desk.start({ title: part, brief: `Find out about ${part}.`, skill: null });
      return write(`I am having ${title} looked up. Keep going meanwhile.`);
    }
    const quiz = {
      "Quiz me": QUIZ,
      "Quiz me quickly": QUIZ.slice(0, 3),
      "Let me draw": QUIZ.slice(7),
    };
    if (question in quiz || question === "Practice with me what is due today") {
      await step();
      const due = tools.practiceNow();
      const items =
        quiz[question as keyof typeof quiz] ?? QUIZ.filter((q) => due.includes(q.skill));
      tools.card({
        kind: "exercises",
        title: question === "Let me draw" ? "A box" : "Japanese, a bit of everything",
        items: items.map((item) => ExercisesInput.items.element.parse(item)),
        outcomes: items.map(() => null),
      });
      return write("Answer these one by one. Not knowing is fine.");
    }
    const answers = about.find((a) => a.text.includes("set id "));
    if (answers) {
      await step();
      const [, id = ""] = answers.text.match(/set id (\S+)\./) ?? [];
      const numbers = [...answers.text.matchAll(/^### Number (\d+)[^]*?"""\n([^]*?)\n"""/gm)];
      tools.judgeAnswers(
        id,
        numbers.map(([, number, said = ""]) =>
          said.includes("ごめん、10分遅れます")
            ? {
                number: Number(number),
                verdict: "not yet",
                why: "“ごめん” is too casual for your boss.",
                better: "申し訳ありません。10分遅れます。",
                source: "https://example.com/keigo",
              }
            : {
                number: Number(number),
                verdict: "correct",
                why:
                  attachments.length && said.startsWith("A drawing")
                    ? "The picture shows a box."
                    : "It fits.",
              },
        ),
      );
      return write("You can use these now. Watch how you say sorry at work.");
    }
    if (skill === "still-unclear") {
      await step();
      tools.card(UNCLEAR);
      return write("Draw one box in a minute, without fixing anything.");
    }
    if (question.startsWith("Which of my saved sources go with this one?")) {
      const id = about[0]!.text.match(/id ([\w-]+)/)![1]!;
      const others = (JSON.parse(tools.list()) as { sources: { id: string }[] }).sources.filter(
        (s) => s.id !== id,
      );
      for (const one of [id, ...others.map((s) => s.id)]) tools.read(one);
      tools.linkSources(
        others.map((other, i) => ({
          id,
          other: other.id,
          kind: i ? "first" : "same",
          onThis: "Clearer about the thumb. Skips the wrist.",
          onOther: "Clearer about the wrist. Skips the thumb.",
        })),
      );
      return write("I linked them.");
    }
    if (about.length && !question.startsWith("I'm stuck")) {
      await step();
      return write(
        `You asked about ${about.length}:\n\n${about
          .map(
            (a) => `- ${a.text.replaceAll(/\s+/g, " ").slice(0, 160)}${a.image ? " [seen]" : ""}`,
          )
          .join("\n")}`,
      );
    }
    if (
      /^(I'm stuck|This task is|I had no time|Help me with|Tell me more|How much time)/.test(
        question,
      )
    ) {
      await step();
      return write(`You said: ${question.replaceAll("\n", " / ")}`);
    }
    if (skill === "interview" && space.purpose !== "learn") {
      await step();
      tools.card(GUESS);
      return write("These are my guesses. Pick the closest one, or type your own.");
    }
    if (question === "How will you teach me?") {
      tools.useReadyTeaching("drawing");
      return write("By rules for drawing. You can read them under Rules.");
    }
    if (question === "Make this a Build space") {
      tools.setPurpose("build");
      return write("Done. From now on we work toward something finished.");
    }
    if (skill && skill !== "interview") {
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
    if (/^delete /i.test(question)) {
      const [hit] = JSON.parse(tools.search(question.slice(7)));
      tools.delete([hit.id]);
      return write("Deleted. You can restore it from the library.");
    }
    if (question.startsWith("What do you want to be able to do? Copy")) {
      await step();
      tools.card(SECOND_ROUND);
      return write("A picture you like. Then two choices are left.");
    }
    if (question.startsWith("Paper or a screen?")) {
      await step();
      tools.card(CHECK);
      return write(
        "This is what I understood:\n\n- **Goal:** copy a picture you like\n- **Start:** you have never tried\n- **Tools:** pencil and paper\n- **My guess:** 15 minutes a day",
      );
    }
    if (/^(What do you want to be able to do|Did I get you right\? Yes)/.test(question)) {
      await step();
      const goal = question.match(/^What do you want to be able to do\? (?!\(skipped\))(.+)/)?.[1];
      if (goal) profile.remember({ topic: "Goal", text: goal, everywhere: false });
      // Asking again finds the sources saved the first time.
      const read = [];
      for (const { url, title, reason, labels, folder } of PAGES) {
        onStep({ kind: "web", detail: title });
        const saved = await tools.save({ url, title, reason, labels, folder });
        read.push(saved.match(/with id ([\w-]+)/)![1]!);
      }
      const [lines, heads, ...later] = PLAN.stages;
      const old = plans().find((p) => p.learning);
      tools.setPlan(
        {
          ...PLAN,
          stages: [
            { ...lines!, sourceIds: read },
            {
              ...heads!,
              sourceIds: [read[0]],
              choice: "Some start with heads. Boxes come first here, because your lines are new.",
            },
            ...later,
          ],
        },
        { ...(old && { id: old.id }), startOver: true },
      );
      return write("Today, draw 20 straight lines. It takes 10 minutes.");
    }
    if (question === "Plan my move") {
      await step();
      tools.setPlan(moving());
      return write(
        "The contract decides the rest. I am least sure how long the moving firms need.",
      );
    }
    if (question === "The owner sent the contract") {
      await step();
      const plan = plans().find((p) => p.goal === "Move to a new flat")!;
      const task = tasksOf(plan).find((t) => t.wait)!;
      tools.changePlan({
        id: plan.id,
        change: [{ id: task.id, wait: "" }],
        add: [{ title: "Read the contract", stage: "Paperwork" }],
      });
      return write("It no longer waits. I did not tick it, because you have not signed yet.");
    }
    if (question === "List what to ask the owner") {
      await step();
      tools.setPlan({
        goal: "Ask the owner",
        learning: false,
        stages: [
          { name: "", tasks: [{ title: "Are pets fine?" }, { title: "Who pays the water?" }] },
        ],
      });
      return write("Two to start with.");
    }
    if (question.startsWith("I drew the lines")) {
      await step();
      const [plan] = plans();
      tools.changePlan({ id: plan!.id, change: [{ id: tasksOf(plan!)[0]!.id, done: true }] });
      return write("Nice. Boxes are next.");
    }
    if (question.startsWith("Review my work")) {
      await step();
      const task = plans()
        .flatMap(tasksOf)
        .find((t) => question.includes(t.title));
      if (!attachments.length)
        return write("Send me a photo of it. I can't judge what I don't see.");
      const before = task && (await tools.lastWork(task.id));
      const again = !!before?.pictures.length;
      const far = {
        what: "The far edges spread apart. They should lean toward each other.",
        where: "The two boxes at the top right",
      };
      tools.review({
        taskId: task?.id,
        title: task?.title ?? "Your work",
        result: again ? "good enough" : "not yet",
        good: again ? [{ what: "Your far edges now lean together.", where: "All five boxes" }] : [],
        missing: again ? [] : [far],
        next: again
          ? "Turn the box and draw it from below."
          : "Draw 5 boxes. Check only the far edges.",
        change: again ? "Better. Last time the far edges spread apart." : undefined,
        unseen: again ? "The lower left corner is too dark." : undefined,
      });
      return write(again ? "This is good enough." : "This does not work yet. The boxes look bent.");
    }
    const card = SAMPLE_CARDS.find((c) => c.when.test(skill ?? question));
    if (card) {
      await step();
      if (/ source$/i.test(question) && card.card.kind === "steps") {
        const { sources } = JSON.parse(tools.list()) as {
          sources: { id: string; title: string }[];
        };
        const sourceId = sources.find((s) => s.title === PAGES[1]!.title)!.id;
        const from = [1, 2].map((number) => ({
          title: `Copy picture ${number}`,
          text: "Look first.",
          sourceId,
          picture: number,
        }));
        tools.card({ ...card.card, steps: from });
        return write(card.say);
      }
      const id = tools.card(card.card).match(/Card id: (\S+)/)?.[1];
      if (id && card.card.kind === "map")
        tools.saveCard({ id, reason: "See what comes next.", labels: ["Path"], folder: "My goal" });
      return write(card.say);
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
    const model = {
      default: "claude-opus-5-6",
      opus: "claude-opus-5-6",
      haiku: "claude-haiku-5-5",
    }[choice.model ?? ""];
    const usage = { model: model ?? "claude-sonnet-5-6", effort: choice.effort ?? "medium" };
    onUsage({ ...usage, tokens: null });
    if (attachments.length) {
      await step();
      const recording = attachments.find((a) => a.kind === "recording");
      if (recording && listen) {
        const heard = await listen(await tools.recording(recording.id), question, signal);
        if (/keep/i.test(question))
          await tools.saveFile({
            id: recording.id,
            title: "My work: speaking 1",
            reason: "Compare your next recording with it.",
            labels: ["Speaking"],
            folder: "My work",
            text: heard,
          });
        return write(heard);
      }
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
    tools.addToInbox(EXTRA);
    onUsage({ ...usage, tokens: { read: 48_300, cached: 31_000, written: 1_250 } });
    return write(
      "Start with the first one. **A hand is one flat box with small boxes on top.**\n\nTry it now: draw the palm box three times, then add the fingers.",
    );
  },
});
