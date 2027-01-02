import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium, type Locator, type Page } from "playwright";
import { serve } from "../server/app.ts";
import { StorageError } from "../server/bucket.ts";
import { Skills } from "../server/skills.ts";
import type { Reader } from "../server/reader.ts";
import { standIn, standInFetcher, standInLook, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";
import type { Pc } from "../server/transcripts.ts";
import { readUpload } from "../server/uploads.ts";
import type { Card } from "../shared/cards.ts";
import { strokesOf } from "../server/strokes.ts";
import { ExercisesInput, type ItemInput } from "../shared/exercises.ts";
import { LINK_KINDS } from "../shared/links.ts";
import { follow, type Spot } from "../shared/strokes.ts";
import { startTurn } from "../test/start-turn.ts";
import page from "../web/index.html";

// Set SHOTS to a folder to keep screenshots.
// Set CHROMIUM_PATH to use a browser that Playwright did not install.
const shots = process.env.SHOTS;
let dir: string;
let browser: Browser;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-e2e-"));
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
afterAll(async () => {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A new space stays quiet here unless the test is about the interview. */
const start = (
  name: string,
  pause = 60,
  interview = false,
  password: string | null = null,
  pc?: Pc,
  reader: Reader = standInReader,
) => {
  const skills = new Skills(join(dir, name, "skills"), standInFetcher);
  skills.enable("interview", interview);
  return serve({
    store: new Store(join(dir, name)),
    skills,
    agent: standIn(pause),
    reader,
    look: standInLook,
    page,
    port: 0,
    access: { address: null, password },
    pc,
  });
};

async function open(url: URL, width: number, height: number) {
  const tab = await browser.newPage({ viewport: { width, height } });
  tab.setDefaultTimeout(8000);
  const errors: string[] = [];
  tab.on("pageerror", (e) => errors.push(e.message));
  tab.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  // Every test starts its own server, and each builds the page on its first visit.
  await tab.goto(url.href, { timeout: 30_000 });
  const shot = async (name: string) => {
    await tab.waitForTimeout(500);
    // Only the parts inside the page scroll, never the page itself.
    const below = await tab.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    expect(await tooWide(tab)).toEqual([]);
    expect(below).toBeLessThanOrEqual(0);
    if (shots) await tab.screenshot({ path: join(shots, `${name}-${width}.png`) });
  };
  return { tab, errors, shot };
}

/** The buttons beside the paperclip. On a phone they are behind the plus. */
async function tool(tab: Page, name: "Skills" | "Sources" | "Workers") {
  if (tab.viewportSize()!.width >= 640)
    return tab.getByRole("button", { name, exact: true }).click();
  await tab.getByRole("button", { name: "Add", exact: true }).click();
  await tab.getByRole("menuitem", { name, exact: true }).click();
}

/** Pictures without white paper behind them. Dark text in a see-through one cannot be read on a dark page. */
const withoutPaper = (tab: Page) =>
  tab.evaluate(() =>
    [...document.querySelectorAll("img")]
      .filter((img) => img.naturalWidth)
      .filter((img) => getComputedStyle(img).backgroundColor !== "rgb(255, 255, 255)")
      .map((img) => img.src.slice(0, 80)),
  );

/**
 * What sticks out sideways in the page, the chat and every open panel. This has to stay empty. Only tables, code and rows
 * of pictures or labels scroll sideways, each inside its own frame.
 */
const tooWide = (tab: Page) =>
  tab.evaluate(() => {
    const frames = [
      ...document.querySelectorAll(
        "html, main, [data-conversation], [role=dialog], [role=dialog] *",
      ),
    ];
    return frames
      .filter(
        (f) =>
          f.scrollWidth > f.clientWidth &&
          (!f.closest("[role=dialog]") || /auto|scroll/.test(getComputedStyle(f).overflowY)) &&
          !f.matches("pre, textarea, table, :has(> table)") &&
          !/ overflow-x-auto/.test(` ${f.className}`),
      )
      .flatMap((f) => {
        const edge = f.getBoundingClientRect().left + f.clientWidth;
        const wide = [...f.querySelectorAll("*")].filter((e) => {
          const { left, right } = e.getBoundingClientRect();
          const inside = getComputedStyle(e).overflowX === "visible" ? left + e.scrollWidth : 0;
          return Math.max(right, inside) > edge + 1;
        });
        return [
          `${f.tagName} by ${f.scrollWidth - f.clientWidth}`,
          ...wide.slice(-3).map((e) => e.outerHTML.slice(0, 200)),
        ];
      });
  });

const until = async (is: () => boolean) => {
  for (let left = 50; left && !is(); left--) await Bun.sleep(100);
  expect(is()).toBe(true);
};

const ask = async (tab: Page, text: string) => {
  await tab.getByRole("textbox").fill(text);
  await tab.keyboard.press("Enter");
};

const fromMenu = async (tab: Page, name: string) => {
  await tab.getByRole("button", { name: "More", exact: true }).click();
  await tab.getByRole("menuitem", { name }).click();
};

const isFor = async (tab: Page, purpose: string) => {
  await tab.getByRole("button", { name: "More", exact: true }).click();
  await tab.getByRole("menuitem", { name: `Purpose: ${purpose}` }).waitFor();
  await tab.keyboard.press("Escape");
};

const create = async (tab: Page, name: string, purpose = "Learn") => {
  await tab.getByRole("radio", { name: purpose, exact: true }).click();
  await ask(tab, name);
};

/** Fully inside the row that scrolls, not only somewhere in the page. */
const expectInView = async (chip: Locator) => {
  const [box, row] = await Promise.all([
    chip.boundingBox(),
    chip.locator("xpath=../..").boundingBox(),
  ]);
  expect(box!.x).toBeGreaterThanOrEqual(row!.x);
  expect(box!.x + box!.width).toBeLessThanOrEqual(row!.x + row!.width);
};

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "ask, save two sources, find one again (%i wide)",
  async (width, height) => {
    const server = start(`path-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await tab.getByRole("heading", { name: "What is this space for?" }).waitFor();
    await shot("1-first-run");
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await shot("2-home");

    await ask(tab, "I can't draw hands");
    await tab.getByText("A hand is one flat box").waitFor();
    await tab.getByRole("button", { name: "Library, 2" }).waitFor();
    // Kanji must come from the Japanese font, so they never show in their Chinese shape.
    const font = await tab.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter(
        (f) => f.family.includes("Noto Sans JP") && f.status === "loaded",
      ).length;
    });
    expect(font).toBeGreaterThan(0);
    await tab
      .getByText(/Sonnet 5\.6, medium effort · 18\.6K new tokens, 31K reused · \d+ s/)
      .waitFor();
    await shot("3-found");

    await tab.getByRole("button", { name: "Usage, 5 hours 42%, Week 83%" }).click();
    const usage = tab.getByRole("dialog");
    await usage.getByRole("meter", { name: "5 hours" }).first().waitFor();
    await usage.getByText("1 answer, 18.6K new tokens, 31K reused").waitFor();
    const reused = usage.getByRole("progressbar", { name: "Reused" });
    expect(await reused.getAttribute("aria-valuenow")).toBe("64");
    await usage.getByText("sample@example.com").waitFor();
    await shot("3-usage");
    await tab.keyboard.press("Escape");
    await usage.waitFor({ state: "detached" });

    await ask(tab, "where is the one where the thumb starts low?");
    await tab.getByText("This is the one you described.").waitFor();
    const answer = tab.locator("section").last();
    // Only the source with its folder, and the steps behind the answer.
    expect(await answer.getByRole("button", { name: /step/ }).count()).toBe(1);
    expect(await answer.getByRole("button").count()).toBe(3);
    await answer.getByRole("button", { name: /^Hands built from boxes/ }).click();
    await tab.getByRole("button", { name: "Read transcript" }).waitFor();
    await shot("4-card");
    await tab.getByRole("button", { name: "Read transcript" }).click();
    await tab.getByRole("dialog").getByText("The thumb starts low").waitFor();
    await shot("5-copy");
    await tab.keyboard.press("Escape");
    await tab.getByRole("dialog").waitFor({ state: "detached" });

    await tab.getByRole("button", { name: "Library, 2" }).click();
    await shot("6-folders");
    await tab.getByRole("button", { name: /^Hands\s*2$/ }).click();
    // A page keeps its own pictures. Each opens large, and Escape steps back one level at a time.
    await tab.getByRole("button", { name: /^漫画の手の描き方/ }).click();
    await tab.getByRole("button", { name: "Page 3 of 3" }).click();
    await shot("7-page-pictures");
    await tab.getByRole("button", { name: "View 指" }).click();
    const large = tab.getByRole("button", { name: "Zoom in" });
    await large.waitFor();
    await shot("7-picture-large");
    await tab.keyboard.press("Escape");
    await large.waitFor({ state: "detached" });
    await tab.getByRole("button", { name: "Read saved copy" }).click();
    const inside = tab.getByRole("img", { name: "指" }).last();
    await inside.waitFor();
    expect(await inside.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await shot("7-picture-inside");
    await tab.keyboard.press("Escape");
    await inside.waitFor({ state: "detached" });
    await tab
      .getByRole("dialog")
      .getByRole("button", { name: /Hands built/ })
      .click();
    await tab.getByRole("combobox", { name: "Folder" }).fill("Basics");
    await tab.getByRole("option", { name: /Create/ }).waitFor();
    await shot("6-move");
    await tab.getByRole("option", { name: /Create/ }).click();
    await shot("6-moved");
    const back = tab.getByRole("button", { name: "All folders" });
    await back.click();
    await tab.getByRole("button", { name: /^Basics\s*1$/ }).waitFor();
    await tab.getByRole("searchbox").or(tab.getByLabel("Search the library")).first().fill("漫画");
    await tab.getByRole("dialog").getByText("まず").waitFor();
    expect(
      await tab
        .getByRole("dialog")
        .getByRole("button", { name: /Hands built/ })
        .count(),
    ).toBe(0);
    await shot("6-library");

    await tab.reload();
    await tab.getByText("This is the one you described.").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "an answer survives a page reload and can be stopped",
  async () => {
    const server = start("stop", 1500);
    const { tab, errors, shot } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I can't draw hands");
    await tab.getByText("Looking in your library", { exact: true }).waitFor();
    await tab.reload();
    await tab.getByText("Searching the web", { exact: true }).waitFor();
    await shot("7-working");
    await tab.getByRole("button", { name: /stop/i }).click();
    await tab.getByText("This answer was stopped.").waitFor();
    await tab.getByRole("button", { name: "Ask again" }).click();
    // On a busy computer the first source is saved before Stop is pressed. Asking again then finds that one.
    await tab
      .getByText(/A hand is one flat box|This is the one you described/)
      .waitFor({ timeout: 15_000 });
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "a fact told in one space is known in another, and can be edited and removed (%i wide)",
  async (width, height) => {
    const server = start(`profile-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Cloud");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I am a .NET developer with two years of experience, and I studied software");
    await tab.getByRole("button", { name: "Remembered about you" }).click();
    const panel = tab.getByRole("dialog");
    await panel.getByText("Only Cloud knows").waitFor();
    await shot("8-about-you");
    await panel.getByRole("button", { name: "Edit work" }).click();
    await panel.getByRole("textbox", { name: "Work" }).fill("Backend developer");
    await tab.keyboard.press("Enter");
    await panel.getByText("Backend developer").waitFor();
    await tab.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    const mono = await tab.evaluate(() =>
      [...document.fonts].some((f) => f.family.includes("Geist Mono") && f.status === "loaded"),
    );
    expect(mono).toBe(true);
    await shot("9-remembered");

    await fetch(new URL("/api/spaces", server.url), {
      method: "POST",
      body: '{"name":"Drawing","purpose":"learn"}',
    });
    await tab.evaluate(async () => {
      const spaces = (await (await fetch("/api/spaces")).json()) as { id: string; name: string }[];
      localStorage.setItem("co-bench:space", spaces.find((s) => s.name === "Drawing")!.id);
    });
    await tab.reload();
    await fromMenu(tab, "About you");
    await panel.getByText("Backend developer").waitFor();
    expect(await panel.getByText("Beginner").count()).toBe(0);
    await panel.getByText("Backend developer").hover();
    await panel.getByRole("button", { name: "Remove Work" }).click();
    await tab.waitForTimeout(400);
    await panel.getByRole("button", { name: "Remove Work" }).click();
    await panel.getByText("Nothing here yet").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "an answer shows while it is written, and stopping keeps the text so far",
  async () => {
    const server = start("stream", 1500);
    const { tab, errors, shot } = await open(server.url, 1280, 500);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I am new to this");
    await tab.getByText("Good to know.").waitFor();
    const answer = tab.locator("section").last();
    expect(await answer.innerText()).not.toContain("Dockerfile");
    const top = async () => (await answer.boundingBox())!.y;
    const before = await top();
    await shot("10-writing");
    // A short answer cannot be scrolled away, so there is no empty space under it.
    await tab.locator("[data-conversation]").evaluate((el) => el.scrollTo(0, el.scrollHeight));
    expect(await top()).toBe(before);
    await tab.getByRole("button", { name: /stop/i }).click();
    await tab.getByText("This answer was stopped.").waitFor();
    expect(await answer.innerText()).toContain("Good to know.");
    expect(await answer.innerText()).not.toContain("Dockerfile");
    expect(await top()).toBe(before);

    await tab.getByRole("button", { name: "Ask again" }).click();
    await tab.locator("section").nth(1).getByText("Good to know.").waitFor();
    const second = await top();
    expect(second).toBeLessThan(120);
    await tab.locator("section").nth(1).getByText("Dockerfile").waitFor({ timeout: 15_000 });
    expect(await top()).toBe(second);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "files and the chosen model go with the question (%i wide)",
  async (width, height) => {
    const server = start(`files-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await tab.getByRole("combobox", { name: "Model" }).click();
    await tab.getByRole("option", { name: /Haiku/ }).waitFor();
    await shot("11-models");
    await tab.getByRole("option", { name: /Haiku/ }).click();
    await tab.getByRole("combobox", { name: "Effort" }).waitFor({ state: "detached" });
    await tab.getByRole("combobox", { name: "Model" }).click();
    await tab.getByRole("option", { name: /^Opus/ }).click();
    await tab.getByRole("combobox", { name: "Effort" }).click();
    await tab.getByRole("option", { name: "High effort", exact: true }).click();

    const attach = (files: { name: string; mimeType: string; buffer: Buffer }[]) =>
      tab.locator('input[type="file"]').setInputFiles(files);
    await attach([{ name: "app.exe", mimeType: "", buffer: Buffer.from([0x4d, 0x5a, 0, 0xff]) }]);
    await ask(tab, "What is this?");
    await tab.getByText(/app\.exe can't be read/).waitFor();
    expect(await tab.getByRole("textbox").inputValue()).toBe("What is this?");
    await tab.getByRole("button", { name: /remove app/i }).click();

    const drawing = await tab.screenshot();
    await attach([
      { name: "my-hand.png", mimeType: "image/png", buffer: drawing },
      { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Palm first") },
    ]);
    await shot("12-attached");
    await ask(tab, "How is my drawing?");
    await tab.getByText("I got my-hand.png (image), notes.txt (text).").waitFor();
    await tab.getByText(/Opus 5\.6, high effort/).waitFor();
    await tab.getByText("Library, 0").waitFor();
    await shot("13-sent");

    await tab.reload();
    await tab.getByText("How is my drawing?").waitFor();
    await tab.waitForFunction(() =>
      [...document.querySelectorAll("section img")].some(
        (i) => (i as HTMLImageElement).naturalWidth > 0,
      ),
    );
    await tab.getByRole("combobox", { name: "Model" }).getByText("Opus").first().waitFor();
    // The refused file makes the browser log one failed request.
    expect(errors.filter((e) => !e.includes("status of 400"))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "code is colored, and a snippet lands in the library (%i wide)",
  async (width, height) => {
    const server = start(`code-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Cloud");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "Give me a Dockerfile");
    await tab.getByRole("button", { name: "Library, 1" }).waitFor();
    const colorOf = (text: string) =>
      tab
        .locator("pre span", { hasText: text })
        .first()
        .evaluate((el) => getComputedStyle(el).color);
    expect(await colorOf("FROM")).not.toBe(await colorOf("# Build the app"));
    await shot("14-code");
    await tab.getByRole("button", { name: "Library, 1" }).click();
    await tab.getByLabel("Search the library").first().fill("ENTRYPOINT");
    const library = tab.getByRole("dialog");
    await library.getByRole("button", { name: /^Dockerfile for a .NET API/ }).click();
    await tab.getByRole("button", { name: "Open note" }).click();
    await tab.getByRole("dialog").locator("pre", { hasText: "ENTRYPOINT" }).waitFor();
    await shot("15-note");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent("another website cannot reach the program", async () => {
  const server = start("guard");
  const spaces = new URL("/api/spaces", server.url);
  const post = (origin: string) =>
    fetch(spaces, {
      method: "POST",
      headers: { origin },
      body: '{"name":"Drawing","purpose":"learn"}',
    });
  expect((await post("https://evil.example")).status).toBe(403);
  expect((await fetch(spaces, { headers: { host: `evil.example:${server.port}` } })).status).toBe(
    403,
  );
  expect((await post(server.url.origin)).status).toBe(200);
  await server.stop(true);
});

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "run deep research, manage skills, and keep an attached picture (%i wide)",
  async (width, height) => {
    const server = start(`skills-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    const box = tab.getByRole("textbox", { name: "Message" });

    await box.press("/");
    await tab.getByRole("option", { name: /Deep research/ }).waitFor();
    await shot("20-skill-picker");
    await tab.keyboard.press("Enter");
    await tab.getByRole("button", { name: "Deep research" }).waitFor();
    await box.fill("how to draw hands");
    await shot("21-skill-picked");
    await box.press("Enter");
    await tab.getByText("I used deep-research.").waitFor();
    expect(await tab.getByRole("button", { name: "Deep research" }).count()).toBe(0);
    await shot("22-researched");

    await tool(tab, "Skills");
    await tab.getByRole("option", { name: /Add or turn off/ }).click();
    const panel = tab.getByRole("dialog", { name: "Skills" });
    await panel.getByRole("textbox").fill("not a place");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await panel.getByText("Use a GitHub link").waitFor();
    await panel.getByRole("textbox").fill("https://github.com/sample/drawing");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await panel.getByRole("button", { name: "Browse sample/drawing" }).click();
    const shop = tab.getByRole("dialog", { name: "sample/drawing" });
    await shop.getByText("Partly works").waitFor();
    await shot("23-marketplace");
    await shop.getByRole("button", { name: "Add Quiz me" }).click();
    await shop.getByText("Added", { exact: true }).waitFor();
    await shop.getByRole("button", { name: "Back" }).click();
    await panel.getByRole("switch", { name: "Quiz me" }).waitFor();

    await panel.getByRole("button", { name: "Write a skill" }).click();
    const form = tab.getByRole("dialog", { name: "New skill" });
    await form.getByLabel("Name").fill("Weekly plan");
    await form.getByLabel("When to use it").fill("When I ask what to practice this week");
    await form.getByLabel("What the agent should do").fill("Plan seven short sessions.");
    await shot("24-write");
    await form.getByRole("button", { name: "Save skill" }).click();
    await panel.getByRole("switch", { name: "Weekly plan" }).waitFor();
    await panel.getByRole("switch", { name: "Quiz me" }).click();
    await shot("25-skills");
    await tab.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    await box.press("/");
    await tab.getByRole("option", { name: /Weekly plan/ }).waitFor();
    expect(await tab.getByRole("option", { name: /Quiz me/ }).count()).toBe(0);
    await tab.keyboard.press("Escape");

    const image = await tab.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 300;
      canvas.height = 400;
      const c = canvas.getContext("2d")!;
      c.fillStyle = "#f2d6e0";
      c.fillRect(0, 0, 300, 400);
      c.fillStyle = "#33262b";
      c.arc(150, 170, 80, 0, 7);
      c.fill();
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    await tab
      .locator('input[type="file"]')
      .setInputFiles([
        { name: "goal.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") },
      ]);
    await box.fill("This is my goal");
    await box.press("Enter");
    await tab.getByText("I got goal.png").waitFor();
    await tab.getByRole("button", { name: /^Goal: anime portrait/ }).click();
    await tab.getByRole("button", { name: "Open picture" }).waitFor();
    expect(await withoutPaper(tab)).toEqual([]);
    await shot("26-kept-picture");
    expect(errors.filter((e) => !e.includes("400"))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "answers come as steps, maps, comparisons and questions (%i wide)",
  async (width, height) => {
    const server = start(`cards-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();

    await ask(tab, "Show me how to draw a hand");
    const steps = tab.getByRole("region", { name: "Hand from boxes" });
    const showing = (name: string) => steps.getByRole("button", { name }).filter({ visible: true });
    const open2 = steps.locator("div:not([inert]) > div button", { hasText: "Done, next" });
    await tab.getByText("Draw each step before you open the next.").waitFor();
    await tab.getByRole("button", { name: "I'm stuck here" }).first().waitFor();
    await open2.first().click();
    await shot("30-steps");
    await steps.getByRole("button", { name: "View Add four short boxes" }).click();
    await tab.getByRole("button", { name: "Zoom in" }).waitFor();
    await tab.waitForTimeout(500);
    expect(await withoutPaper(tab)).toEqual([]);
    await shot("30-step-large");
    await tab.keyboard.press("Escape");
    await tab.getByRole("button", { name: "Zoom in" }).waitFor({ state: "detached" });
    // Where you were is still there after closing the page.
    await tab.reload();
    await steps.getByText("The middle one is the longest.").waitFor();
    const at = await steps.locator('[aria-current="step"]').innerText();
    expect(at).toContain("Add four short boxes");
    await showing("I'm stuck here").nth(1).click();
    const stuck = 'You said: I\'m stuck on step 2 of "Hand from boxes": Add four short boxes.';
    await tab.getByText(stuck).waitFor();
    // Later steps can need help too.
    await showing("I'm stuck here").nth(1).waitFor();

    await ask(tab, "What is my path?");
    const map = tab.getByRole("region", { name: "Path to your goal" });
    await map.getByText("A box shows depth.").waitFor();
    await map.getByRole("button", { name: /^Heads/ }).click();
    await map.getByText("Your goal is a face.").waitFor();
    await shot("31-map");
    // The agent keeps a path by itself. The user keeps the rest.
    const where = (card: typeof map) => card.getByRole("button", { name: /^Go to .* in / });
    await where(map).waitFor();
    await steps.getByRole("button", { name: "Save" }).click();
    // A saved card says where it is, and leads there, whatever the library showed before.
    await tab.getByRole("button", { name: /^Library, / }).click();
    const library = tab.getByRole("dialog", { name: "Library" });
    await library.getByRole("searchbox").fill("nothing like this");
    await library.getByText(/^Nothing saved about/).waitFor();
    await tab.keyboard.press("Escape");
    await tab.keyboard.press("Escape");
    await library.waitFor({ state: "hidden" });
    await where(steps).click();
    const saved = library.locator("[data-target]");
    await saved.getByText("Hand from boxes").waitFor();
    // The drawing inside it is its thumbnail.
    const thumbnail = saved.locator("img").first();
    expect(
      await thumbnail.evaluate((img: HTMLImageElement) =>
        img.decode().then(() => img.naturalWidth > 0),
      ),
    ).toBe(true);
    await shot("31b-at-the-source");
    await tab.keyboard.press("Escape");
    await library.waitFor({ state: "hidden" });
    await map.getByRole("button", { name: "Tell me more" }).click();
    await tab.getByText("You said: Tell me more about Heads.").waitFor();

    await ask(tab, "Paper or a tablet?");
    await tab.getByText("My pick").waitFor();
    await shot("32-comparison");

    await ask(tab, "Plan my week");
    await tab.getByRole("radio", { name: /1 hour/ }).click();
    await tab.getByRole("button", { name: "Next" }).last().click();
    // This one takes several answers, and a second tap takes one back.
    const send = tab.getByRole("button", { name: "Send", exact: true });
    await tab.getByRole("checkbox", { name: "Clean lines" }).click();
    await tab.getByRole("checkbox", { name: "Clean lines" }).click();
    expect(await send.isDisabled()).toBe(true);
    await tab.getByRole("checkbox", { name: "Clean lines" }).click();
    await tab.getByRole("checkbox", { name: "A character" }).click();
    await shot("33-questions");
    await send.click();
    await tab
      .getByText(
        "You said: How much time do you have? 1 hour / What do you want first? Clean lines, A character",
      )
      .waitFor();
    expect(await tab.getByRole("radiogroup").count()).toBe(0);

    await tab.getByRole("button", { name: "Library, 2" }).click();
    await library.getByRole("button", { name: /^Hand from boxes/ }).click();
    await tab.getByRole("button", { name: "Open steps" }).click();
    const opened = tab.getByRole("dialog", { name: "Hand from boxes" });
    // Kept steps open where the conversation left off.
    await opened.getByText("The middle one is the longest.").waitFor();
    await shot("34-kept-steps");
    await tab.keyboard.press("Escape");
    await opened.waitFor({ state: "hidden" });
    await tab.keyboard.press("Escape");

    // Another space finds it, adds it, and lets it go again.
    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByLabel("Find a space").fill("Comics");
    await tab.keyboard.press("Enter");
    await create(tab, "Comics");
    await tab.getByRole("button", { name: "Library, 0" }).click();
    await library.getByRole("searchbox").fill("boxes");
    const others = library.getByRole("region", { name: "In your other spaces" });
    await others.getByRole("button", { name: /^Hand from boxes/ }).click();
    await shot("35-other-space");
    await tab.getByRole("button", { name: "Add to this library" }).click();
    await others.getByRole("button", { name: /^Hand from boxes/ }).waitFor({ state: "hidden" });
    await shot("36-shared");
    await library.getByRole("button", { name: /^Hand from boxes.*From Drawing/s }).click();
    await tab.getByRole("button", { name: "Take out of this library" }).click();
    await others.getByRole("button", { name: /^Hand from boxes/ }).waitFor();
    await tab.getByRole("button", { name: "Undo" }).click();
    await library.getByRole("button", { name: /^Hand from boxes.*From Drawing/s }).waitFor();
    await tab.keyboard.press("Escape");

    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByRole("option", { name: /Drawing/ }).click();
    await tab.getByRole("button", { name: "Library, 2" }).click();
    await library.getByRole("button", { name: /^Hand from boxes/ }).click();
    await shot("37-delete");
    await tab.getByRole("button", { name: "Delete", exact: true }).click();
    await library.getByRole("button", { name: "Recently deleted, 1" }).click();
    await shot("38-deleted");
    await library.getByRole("button", { name: "Restore Hand from boxes" }).click();
    await library.getByRole("button", { name: /^Hand from boxes/ }).waitFor();
    await tab.keyboard.press("Escape");
    await ask(tab, "Delete path");
    await tab.getByText("You can restore it from the library.").waitFor();
    await tab.getByRole("button", { name: "Library, 1" }).waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "a new space interviews the user, and every question can be skipped (%i wide)",
  async (width, height) => {
    const server = start(`interview-${width}`, 60, true);
    const { tab, errors, shot } = await open(server.url, width, height);
    const goal = tab.getByRole("heading", { name: "What do you want to be able to do?" });
    const level = tab.getByRole("heading", { name: "What can you do today?" });
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    const home = tab.getByRole("heading", { name: "What are you stuck on?" });
    const roadmap = tab.getByRole("region", { name: /^Plan: / });
    await create(tab, "Drawing");
    await goal.waitFor();
    await tab.getByText("Pick one", { exact: true }).waitFor();
    await shot("40-interview");
    await tab.getByRole("radio", { name: "Draw my own anime character" }).click();
    await tab.getByRole("button", { name: "Next", exact: true }).click();
    await level.waitFor();
    await skip.click();
    await tab
      .getByText(
        "What do you want to be able to do? Draw my own anime character What can you do today? (skipped)",
      )
      .waitFor();
    await roadmap.getByText("0 of 2 done").waitFor();
    await shot("41-interview-done");
    await fromMenu(tab, "About you");
    const about = tab.getByRole("dialog", { name: "About you" });
    await about.getByText("Only Drawing knows").waitFor();
    await about.getByText("Draw my own anime character").waitFor();
    await tab.keyboard.press("Escape");
    await about.waitFor({ state: "hidden" });

    // Turned off, a new space is left alone.
    const turn = async () => {
      await tool(tab, "Skills");
      await tab.getByRole("option", { name: /Add or turn off/ }).click();
      const panel = tab.getByRole("dialog", { name: "Skills" });
      await panel.getByRole("switch", { name: "Interview" }).click();
      await tab.waitForTimeout(300);
      await tab.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden" });
    };
    await turn();
    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByLabel("Find a space").fill("Cloud");
    await tab.keyboard.press("Enter");
    await create(tab, "Cloud");
    await home.waitFor();
    await tab.waitForTimeout(500);
    expect(await home.isVisible()).toBe(true);
    const offer = tab.getByRole("button", { name: "Interview me first" });
    expect(await offer.count()).toBe(0);

    // Turned on again, the empty space offers it. Skipping everything still gets an answer.
    await turn();
    await offer.click();
    await goal.waitFor();
    await skip.click();
    await level.waitFor();
    await skip.click();
    await roadmap.getByText("0 of 2 done").waitFor();
    await fromMenu(tab, "About you");
    await about.getByText("Nothing here yet").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "extra finds wait in the inbox to be saved or dismissed (%i wide)",
  async (width, height) => {
    const server = start(`inbox-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "How do I draw hands?");
    const more = tab.getByRole("button", { name: "2 more in your inbox" });
    await more.waitFor();
    await shot("50-answer");
    await more.click();
    const library = tab.getByRole("dialog", { name: "Library" });
    await library.getByText("Why thumbs look wrong").waitFor();
    await shot("51-inbox");

    // A page that cannot be read stays, with the reason.
    await library.getByRole("button", { name: "Save Hands from every angle" }).click();
    await library.getByText("No copy could be saved.").waitFor();
    await shot("52-not-saved");
    await library.getByRole("button", { name: "Save Why thumbs look wrong" }).click();
    await library.getByText("Why thumbs look wrong").waitFor({ state: "hidden" });
    await library.getByRole("button", { name: "Dismiss Hands from every angle" }).click();
    await library.getByText("Nothing is waiting").waitFor();
    await tab.getByRole("button", { name: "Undo" }).click();
    await library.getByText("Hands from every angle").waitFor();
    await library.getByRole("button", { name: "Library" }).click();
    await library.getByRole("button", { name: "Inbox, 1" }).waitFor();
    await library.getByRole("button", { name: /^Why thumbs look wrong/ }).waitFor();
    await shot("53-library");
    expect(errors.filter((e) => !e.includes("502"))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "the roadmap is ticked off by the user and by the agent (%i wide)",
  async (width, height) => {
    const server = start(`roadmap-${width}`, 60, true);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    await skip.click();
    await tab.getByRole("heading", { name: "What can you do today?" }).waitFor();
    await skip.click();
    await tab.getByText("Today, draw 20 straight lines.").waitFor();
    const stages = tab.getByRole("region", { name: /^Plan: / });
    await stages.getByText("0 of 2 done").waitFor();
    await stages.getByRole("button", { name: "Use this plan" }).click();
    await tab.getByRole("button", { name: "Plans, 0%" }).waitFor();

    await ask(tab, "I drew the lines");
    await tab.getByRole("button", { name: "Plan updated" }).click();
    const panel = tab.getByRole("dialog", { name: "Roadmap" });
    await panel.getByText("1 of 2 done").waitFor();
    await shot("60-roadmap");
    await panel.getByRole("button", { name: /Heads/ }).click();
    await panel.getByText("Good enough when both eyes sit on one line.").waitFor();
    // The same place closes it again, and another stage does not close by itself.
    await panel.getByRole("button", { name: /Heads/ }).click();
    await panel
      .getByText("Good enough when both eyes sit on one line.")
      .waitFor({ state: "detached" });
    const lines = panel.getByRole("button", { name: /Lines and boxes/ });
    expect(await lines.getAttribute("aria-expanded")).toBe("true");
    await lines.click();
    await panel.getByRole("button", { name: /Lines and boxes.*You are here/s }).click();
    await panel.getByRole("checkbox", { name: /Draw 10 boxes/ }).click();
    // Finishing a stage opens the next one.
    await panel.getByText("Good enough when both eyes sit on one line.").waitFor();
    await shot("61-next-stage");
    await tab.reload();
    await tab.getByRole("button", { name: /^Plans, \d+%/ }).click();
    await panel.getByRole("checkbox", { name: /Draw 5 heads/ }).waitFor();
    await panel.getByRole("button", { name: "Help me with this" }).click();
    await tab.getByText("You said: Help me with this task: Draw 5 heads").waitFor();
    await tab.getByRole("button", { name: /^Plans, \d+%/ }).click();
    await panel.getByRole("button", { name: "Ask to change it" }).click();
    await panel.waitFor({ state: "hidden" });
    expect(await tab.getByRole("textbox").inputValue()).toMatch(/^Change my plan "[^"]+": $/);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "a source leads to others that explain it, and the agent finds what is unclear (%i wide)",
  async (width, height) => {
    const server = start(`links-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "How do I draw hands?");
    await tab.getByRole("button", { name: "2 more in your inbox" }).waitFor();
    const card = tab
      .locator("[data-conversation]")
      .getByRole("button", { name: /^Hands built from boxes/ })
      .first();
    await card.click();
    const details = tab.getByRole("dialog");
    const links = details.getByRole("region", { name: "Goes with this" });
    await links.getByText("Nothing yet.").waitFor();
    await shot("72-no-links");
    // It closes what is open, and the question goes to the chat with the source on it.
    await links.getByRole("button", { name: "Look in my library" }).click();
    await tab.getByText("I linked them.").waitFor();
    await card.click();
    await links.getByRole("heading", { name: "Explains the same" }).waitFor();
    await links.getByText("Clearer about the thumb. Skips the wrist.").waitFor();
    await tab.waitForTimeout(500);
    await shot("73-links");

    // The linked one opens in its place, says the other side of it, and leads back.
    await links.getByRole("button", { name: /^漫画/ }).click();
    await links.getByText("Clearer about the wrist. Skips the thumb.").waitFor();
    await shot("74-linked");
    await details.getByRole("button", { name: "Back to Hands built from boxes" }).click();
    await links.getByText("Clearer about the thumb. Skips the wrist.").waitFor();

    // A wrong link goes away, and comes back with Undo.
    const remove = links.getByRole("button", { name: /^Remove the link to/ });
    await remove.click();
    await links.getByText("Link removed.").waitFor();
    await links.getByRole("button", { name: "Undo" }).click();
    await links.getByText("Clearer about the thumb. Skips the wrist.").waitFor();
    await remove.click();
    await links.getByText("Link removed.").waitFor();
    await tab.keyboard.press("Escape");
    await details.waitFor({ state: "hidden" });
    await card.click();
    await links.getByText("Nothing yet.").waitFor();

    // The user does not have to know what is wrong.
    await details.getByRole("button", { name: "Still unclear" }).click();
    await details.waitFor({ state: "hidden" });
    const question = tab.getByRole("region", { name: "Questions" });
    await question.getByRole("heading", { name: "Which one looks most like yours?" }).waitFor();
    expect(await question.getByRole("radio").count()).toBe(4);
    expect(await question.locator("img").count()).toBe(2);
    await tab.waitForTimeout(500);
    await shot("75-unclear");
    await question.getByLabel("A photo of your own work").setInputFiles({
      name: "mine.png",
      mimeType: "image/png",
      buffer: await tab.screenshot(),
    });
    await tab.getByText("Which one looks most like yours? Look at my photo").first().waitFor();
    await tab.getByRole("button", { name: "View mine.png" }).waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "labels filter the library, a folder and a search (%i wide)",
  async (width, height) => {
    const server = start(`labels-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "How do I draw hands?");
    await tab.getByRole("button", { name: "2 more in your inbox" }).waitFor();
    await ask(tab, "What is my path?");
    await tab.getByRole("button", { name: "Library, 3" }).click();
    const library = tab.getByRole("dialog", { name: "Library" });
    const chip = (name: string) =>
      library.getByRole("button", { name: new RegExp(`^${name} ?\\d`) });
    const card = (name: string) => library.getByRole("button", { name: new RegExp(`^${name}`) });
    await chip("Path").waitFor();
    await shot("70-labels");
    await chip("Beginner").click();
    // The match is inside a folder, and the folders make way for it.
    await card("Hands built from boxes").waitFor();
    expect(await library.getByRole("button", { name: /^My goal/ }).count()).toBe(0);
    expect(await chip("Path").count()).toBe(0);
    await shot("71-picked");
    await library.getByRole("searchbox").fill("depth");
    await library.getByText("Nothing here with Beginner").waitFor();
    await library.getByRole("button", { name: "Clear filters" }).click();
    await card("Path to your goal").waitFor();
    await library.getByRole("searchbox").fill("");
    await library.getByRole("button", { name: /^Hands/ }).click();
    await chip("Japanese").click();
    await card("漫画").waitFor();
    expect(await card("Hands built from boxes").count()).toBe(0);
    await library.getByRole("button", { name: "Clear", exact: true }).click();
    await card("Hands built from boxes").waitFor();

    // A type narrows it down too, next to a search.
    await library.getByRole("combobox", { name: "Type" }).click();
    await shot("71b-types");
    await tab.getByRole("option", { name: /^Video/ }).click();
    await card("Hands built from boxes").waitFor();
    await card("漫画").waitFor({ state: "hidden" });
    await library.getByRole("combobox", { name: "Type" }).click();
    await tab.getByRole("option", { name: "All types" }).click();
    await card("漫画").waitFor();

    // The user makes labels of their own, until one row cannot hold them.
    await card("Hands built from boxes").click();
    const labels = tab.getByRole("region", { name: "Labels" });
    const names = ["Practice every day", "Good for tablets", "Watch again later", "Line quality"];
    await labels.getByRole("combobox", { name: "Edit labels" }).click();
    const find = tab.getByRole("combobox", { name: "Find or name a label" });
    for (const name of [...names, "Hands"]) {
      await find.fill(name);
      await tab.getByRole("option", { name: `Create “${name}”` }).click();
      await labels.getByText(name, { exact: true }).waitFor();
    }
    await find.fill("line");
    await tab.getByRole("option", { name: "Line quality" }).click();
    await labels.getByText("Line quality", { exact: true }).waitFor({ state: "detached" });
    await shot("72-own-labels");
    await tab.keyboard.press("Escape");
    await tab.keyboard.press("Escape");
    await library.getByRole("group", { name: "Filter by label" }).waitFor();
    // Folders are on the screen, so a label that says the same as one stays out of the row.
    expect(await chip("Hands").count()).toBe(0);
    // A wide library has room for all of them.
    if (width > 768) {
      const edge = library.getByRole("separator", { name: "Resize panel" });
      await edge.press("Home");
      for (let i = 0; i < 3; i++) await edge.press("Shift+ArrowLeft");
      await tab.waitForTimeout(500);
    }
    const rowHeight = await library
      .getByRole("group", { name: "Filter by label" })
      .evaluate((row) => row.getBoundingClientRect().height);
    expect(rowHeight).toBeLessThan(50);
    await shot("73-row");
    await library.getByRole("combobox", { name: "All labels" }).click();
    await tab.getByRole("combobox", { name: "Search labels" }).fill("again");
    await shot("74-all-labels");
    await tab.getByRole("option", { name: /^Watch again later/ }).click();
    await tab.keyboard.press("Escape");
    await expectInView(chip("Watch again later"));
    await card("Hands built from boxes").waitFor();
    expect(await card("漫画").count()).toBe(0);
    await tab.reload();
    await tab.getByRole("button", { name: "Library, 3" }).click();
    await library.getByRole("button", { name: /^Hands/ }).click();
    await chip("Practice every day").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "only the conversation scrolls, however long it gets (%i wide)",
  async (width, height) => {
    const server = start(`long-${width}`, 5);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    for (const question of ["Show me how to draw a hand", "Show me again"]) {
      await ask(tab, question);
      await tab.getByRole("region", { name: "Hand from boxes" }).last().waitFor();
      await tab.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
    }
    // A roadmap far down a long conversation once made the whole page scroll.
    await ask(tab, "interview");
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    await skip.click();
    await skip.click();
    await tab.getByRole("region", { name: /^Plan: / }).waitFor();
    await ask(tab, "Show me once more");
    await tab.getByRole("region", { name: "Hand from boxes" }).nth(2).waitFor();
    await shot("80-long");
    // The scrollbar runs to the bottom of the window, and the newest question sits at the top.
    const scroller = tab.locator("[data-conversation]");
    const box = (await scroller.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(height);
    const gap = async () =>
      (await tab.locator("main > div > section").last().boundingBox())!.y - box.y;
    expect(await gap()).toBeLessThan(40);
    // The text box grows with every line and cuts none, also where a line wraps by itself.
    const input = tab.getByRole("textbox");
    const hidden = () => input.evaluate((el) => el.scrollHeight - el.clientHeight);
    const words = "I already try tracing the existing art then the lineart ";
    let tall = 0;
    for (const times of [1, 2, 3, 4]) {
      await input.fill(words.repeat(width > 600 ? times : 1 + times / 4));
      expect(await hidden()).toBeLessThanOrEqual(0);
      tall = (await input.boundingBox())!.height;
    }
    expect(tall).toBeGreaterThan(64);
    await shot("81-long-text");
    // Typing never moves the conversation.
    expect(await gap()).toBeLessThan(40);
    await input.fill("");
    await tab.getByRole("button", { name: /^Library/ }).waitFor();
    expect(await tab.evaluate(() => document.documentElement.scrollTop)).toBe(0);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "typed answers and files keep the questions going (%i wide)",
  async (width, height) => {
    const server = start(`typed-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "Plan my week");
    const first = tab.getByRole("heading", { name: "How much time do you have?" });
    const second = tab.getByRole("heading", { name: "What do you want first?" });
    await first.waitFor();
    // Something else can come first, and the questions wait.
    await tab.getByRole("button", { name: "Ask something else" }).click();
    await tab.getByRole("button", { name: "Back to the questions" }).click();
    await tab
      .locator('input[type="file"]')
      .setInputFiles({ name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("Boxes") });
    await tab.getByPlaceholder("Type your own answer").fill("Two hours on Sunday");
    await tab.keyboard.press("Enter");
    await second.waitFor();
    await tab.getByText("1 file goes with your answers").waitFor();
    await tab.getByRole("checkbox", { name: "Clean lines" }).click();
    await shot("90-typed");
    await ask(tab, "Hands");
    await tab
      .getByText(
        "You said: How much time do you have? Two hours on Sunday / What do you want first? Clean lines, Hands",
      )
      .waitFor();
    await tab.getByText("plan.txt").first().waitFor();
    await tab.getByPlaceholder("Ask, or type / for skills").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test("a deleted space can come back, and its name is free for a fresh start", async () => {
  const server = start("delete-space");
  const { tab, errors, shot } = await open(server.url, 1280, 800);
  const home = tab.getByRole("heading", { name: "What are you stuck on?" });
  await create(tab, "Drawing");
  await home.waitFor();
  await ask(tab, "I can't draw hands");
  await tab.getByRole("button", { name: "Library, 2" }).waitFor();
  const remove = async () => {
    await fromMenu(tab, "Delete space");
    const sure = tab.getByRole("alertdialog", { name: "Delete Drawing?" });
    await sure.waitFor();
    await shot("91-delete-space");
    await sure.getByRole("button", { name: "Delete", exact: true }).click();
  };
  await remove();
  await tab.getByRole("button", { name: "Undo" }).click();
  await tab.getByRole("button", { name: "Library, 2" }).waitFor();
  await remove();
  await tab.getByRole("button", { name: "Restore Drawing" }).waitFor();
  await shot("92-deleted-space");
  await create(tab, "Drawing");
  await home.waitFor();
  await tab.getByRole("button", { name: "Library, 0" }).waitFor();
  expect(errors).toEqual([]);
  await tab.close();
  await server.stop(true);
}, 60_000);

/** The sample space with its first question open. */
async function withQuestions(name: string, width = 1280, height = 800) {
  const server = start(name);
  const opened = await open(server.url, width, height);
  const { tab } = opened;
  await create(tab, "Drawing");
  await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
  await ask(tab, "Plan my week");
  const first = tab.getByRole("heading", { name: "How much time do you have?" });
  const second = tab.getByRole("heading", { name: "What do you want first?" });
  await first.waitFor();
  return { ...opened, server, first, second };
}

test.concurrent(
  "questions survive a reload, another space and other messages",
  async () => {
    const { tab, server, errors, shot, first, second } = await withQuestions("survive");
    await ask(tab, "Two hours");
    await second.waitFor();
    await tab.getByRole("checkbox", { name: "Clean lines" }).click();
    await tab.reload();
    await second.waitFor();
    expect(await tab.getByRole("checkbox", { name: "Clean lines" }).isChecked()).toBe(true);

    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByLabel("Find a space").fill("Cloud");
    await tab.keyboard.press("Enter");
    await create(tab, "Cloud");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByRole("option", { name: /Drawing/ }).click();
    await second.waitFor();

    await tab.getByRole("button", { name: "Ask something else" }).click();
    await ask(tab, "Paper or a tablet?");
    await tab.getByText("My pick").waitFor();
    await shot("93-questions-wait");
    await tab.getByRole("button", { name: "Back to the questions, 1 left" }).click();
    await second.waitFor();
    // A wrong answer can be changed, and own words come back to the box.
    await tab.getByRole("button", { name: "Back", exact: true }).click();
    await first.waitFor();
    expect(await tab.getByRole("textbox").inputValue()).toBe("Two hours");
    await tab.getByRole("textbox").fill("Three hours");
    await tab.getByRole("button", { name: "Next", exact: true }).click();
    await tab.getByRole("checkbox", { name: "A character" }).click();
    await tab.getByRole("button", { name: "Send", exact: true }).click();
    await tab
      .getByText(
        "You said: How much time do you have? Three hours / What do you want first? A character",
      )
      .waitFor();
    await tab.reload();
    await tab.getByText("You said:").waitFor();
    expect(await tab.getByRole("button", { name: /Back to the questions/ }).count()).toBe(0);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "what is in the box goes with the answer, also when sending fails",
  async () => {
    const { tab, server, second } = await withQuestions("box");
    await tab
      .locator('input[type="file"]')
      .setInputFiles({ name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("Boxes") });
    await tab.getByRole("radio", { name: /1 hour/ }).click();
    await tab.getByRole("textbox").fill("only on Sunday");
    await tab.getByRole("button", { name: "Next", exact: true }).click();
    await second.waitFor();
    await tab.getByText("1 file goes with your answers").waitFor();
    await tab.getByRole("checkbox", { name: "Clean lines" }).click();
    await tab.getByRole("textbox").fill("Hands");
    await tab.route("**/ask", (route) => route.abort());
    await tab.getByRole("button", { name: "Send", exact: true }).click();
    await tab.getByText("Co-Bench cannot be reached.").waitFor();
    expect(await tab.getByRole("textbox").inputValue()).toBe("Hands");
    expect(await tab.getByRole("checkbox", { name: "Clean lines" }).isChecked()).toBe(true);
    await tab.unroute("**/ask");
    await tab.getByRole("button", { name: "Send", exact: true }).click();
    await tab
      .getByText("have? 1 hour, only on Sunday / What do you want first? Clean lines, Hands")
      .waitFor();
    await tab.getByText("plan.txt").first().waitFor();
    expect(await tab.getByText("Co-Bench cannot be reached.").count()).toBe(0);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "a half written message is still there after a reload or another space",
  async () => {
    const { tab, server, errors, shot } = await withQuestions("draft");
    await tab.getByRole("button", { name: "Ask something else" }).click();
    await tab.getByRole("textbox").fill("Half a thought");
    await tab
      .locator('input[type="file"]')
      .setInputFiles({ name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("Boxes") });
    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByLabel("Find a space").fill("Cloud");
    await tab.keyboard.press("Enter");
    await create(tab, "Cloud");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    expect(await tab.getByRole("textbox").inputValue()).toBe("");
    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByRole("option", { name: /Drawing/ }).click();
    await tab.getByText("plan.txt").first().waitFor();
    expect(await tab.getByRole("textbox").inputValue()).toBe("Half a thought");
    await shot("94-draft");
    await tab.reload();
    await tab.getByRole("button", { name: /Back to the questions/ }).waitFor();
    expect(await tab.getByRole("textbox").inputValue()).toBe("Half a thought");
    await tab.getByRole("button", { name: "Forget them" }).click();
    await tab.reload();
    await tab.getByRole("button", { name: "Library, 0" }).waitFor();
    expect(await tab.getByRole("button", { name: /Back to the questions/ }).count()).toBe(0);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "a second tab never writes into a deleted space",
  async () => {
    const { tab, server } = await withQuestions("tabs");
    const other = await open(server.url, 1280, 800);
    await fromMenu(other.tab, "Delete space");
    await other.tab.getByRole("button", { name: "Delete", exact: true }).click();
    await other.tab.getByRole("button", { name: "Restore Drawing" }).waitFor();
    await tab.getByRole("button", { name: "Ask something else" }).click();
    await ask(tab, "Paper or a tablet?");
    await tab.getByText("This space was deleted.").waitFor();
    await tab.evaluate(() => window.dispatchEvent(new Event("focus")));
    await tab.getByRole("button", { name: "Restore Drawing" }).waitFor();
    await tab.close();
    await other.tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "when the program stops, the page says so, also over an open panel",
  async () => {
    const server = start("stopped", 60, true);
    const { tab, shot } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    await skip.click();
    await skip.click();
    await tab.getByRole("button", { name: "Plans, draft" }).waitFor();
    await tab.getByText("It takes 10 minutes.").waitFor();
    await server.stop(true);
    await tab.getByText("This page connects again").waitFor();
    await tab.getByRole("button", { name: "Plans, draft" }).click();
    await tab
      .getByRole("dialog", { name: "Roadmap" })
      .getByRole("button", { name: "Mark as done" })
      .first()
      .click();
    await tab.getByText("That did not work").waitFor();
    await shot("95-stopped");
    await tab.close();
  },
  60_000,
);

test.concurrent(
  "the interview asks in rounds and checks what it understood before the roadmap",
  async () => {
    const server = start("rounds", 60, true);
    const { tab, errors, shot } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    const next = tab.getByRole("button", { name: "Next", exact: true });
    const send = tab
      .getByRole("region", { name: "Questions" })
      .getByRole("button", { name: "Send" });
    await tab.getByRole("radio", { name: "Copy a picture I like" }).click();
    await next.click();
    await tab.getByRole("radio", { name: "I have never tried" }).click();
    await send.click();

    await tab.getByRole("heading", { name: "Paper or a screen?" }).waitFor();
    await tab.getByText("My pick").waitFor();
    expect(await tab.getByText("My pick").count()).toBe(1);
    // Advice is never chosen for the user.
    expect(await next.isDisabled()).toBe(true);
    await shot("96-round-two");
    await tab.getByRole("radio", { name: "Paper" }).click();
    await next.click();
    await tab.getByRole("checkbox", { name: "A face" }).click();
    await send.click();

    await tab.getByRole("heading", { name: "Did I get you right?" }).waitFor();
    await tab.getByText("15 minutes a day").waitFor();
    await shot("97-did-i-get-you-right");
    expect(await tab.getByRole("button", { name: "Plans, draft" }).count()).toBe(0);
    await tab.getByRole("radio", { name: "Yes, make my roadmap" }).click();
    await send.click();
    await tab.getByRole("button", { name: "Plans, draft" }).waitFor();
    expect(errors).toEqual([]);
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "every question offers to type an own answer",
  async () => {
    const { tab, server, errors, shot, second } = await withQuestions("own");
    const box = tab.getByPlaceholder("Type your own answer");
    const next = tab.getByRole("button", { name: "Next", exact: true });
    await tab.getByRole("radio", { name: "Type my own answer" }).click();
    await tab.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
    expect(await next.isDisabled()).toBe(true);
    await tab.keyboard.type("Only Sunday");
    await shot("98-own-answer");
    await next.click();

    await second.waitFor();
    await tab.getByRole("button", { name: "Back", exact: true }).click();
    expect(await tab.getByRole("radio", { name: "Type my own answer" }).isChecked()).toBe(true);
    expect(await box.inputValue()).toBe("Only Sunday");
    await box.press("Enter");

    await second.waitFor();
    await tab.getByRole("checkbox", { name: "Clean lines" }).click();
    await tab.getByRole("checkbox", { name: "Type my own answer" }).click();
    await tab.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
    await tab.keyboard.type("hands");
    await tab.keyboard.press("Enter");
    await tab
      .getByText(
        "You said: How much time do you have? Only Sunday / What do you want first? Clean lines, hands",
        { exact: true },
      )
      .waitFor();
    expect(errors).toEqual([]);
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "an exercise says what it trains, on its card and in the roadmap",
  async () => {
    const server = start("purpose", 60, true);
    for (const width of [1280, 390]) {
      const { tab, errors, shot } = await open(server.url, width, 800);
      if (width === 1280) {
        await create(tab, "Drawing");
        const skip = tab.getByRole("button", { name: "Skip", exact: true });
        await skip.click();
        await skip.click();
        await tab.getByRole("button", { name: "Plans, draft" }).waitFor();
        await tab.getByText("Trains: Hand control").waitFor();
        await shot("99-task-purpose");
        await ask(tab, "Show me how to draw a hand");
      }
      const card = tab.getByRole("region", { name: "Hand from boxes" });
      await card.getByText("Seeing big shapes first").waitFor();
      await card.getByText("Shaky lines").waitFor();
      await shot("99-card-purpose");
      expect(errors).toEqual([]);
      await tab.close();
    }
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 900],
  [390, 844],
])(
  "a researched roadmap is a draft until the user takes it (%i wide)",
  async (width, height) => {
    const server = start(`draft-${width}`, 60, true);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    await skip.click();
    await skip.click();
    const roadmap = tab.getByRole("region", { name: /^Plan: / });
    const use = roadmap.getByRole("button", { name: "Use this plan" });
    await roadmap.getByText("Built from 2 sources").waitFor();
    expect(await roadmap.getByRole("button", { name: "Keep my old one" }).count()).toBe(0);
    // Only the stage without a source is called a guess.
    await roadmap.getByRole("button", { name: /Your character.*My guess/s }).waitFor();
    expect(await roadmap.getByText("My guess").count()).toBe(1);
    await roadmap.getByRole("button", { name: "Hands built from boxes" }).waitFor();
    await shot("100-draft");

    // It is still a draft after a reload.
    await tab.reload();
    await use.click();
    await tab.getByRole("button", { name: "Plans, 0%" }).waitFor();
    expect(await use.count()).toBe(0);
    await roadmap.getByRole("button", { name: "Mark as done" }).first().click();
    await tab.getByRole("button", { name: "Plans, 25%" }).waitFor();

    // A new draft never costs the user the roadmap they had.
    await ask(tab, "interview");
    await skip.click();
    await skip.click();
    await tab.getByRole("button", { name: "Plans, draft" }).waitFor();
    await tab.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
    await roadmap.last().getByRole("button", { name: "Keep my old one" }).click();
    await tab.getByRole("button", { name: "Plans, 25%" }).waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "a space is made for a purpose, and the agent confirms its guess (%i wide)",
  async (width, height) => {
    const server = start(`purpose-${width}`, 60, true);
    const { tab, errors, shot } = await open(server.url, width, height);
    const name = tab.getByRole("textbox", { name: "Name of the new space" });
    await ask(tab, "Coffee shops");
    await tab.getByText("Pick what it is for first.").waitFor();
    expect(await name.inputValue()).toBe("Coffee shops");
    await tab.getByRole("radio", { name: "Research", exact: true }).click();
    await tab.getByText("Pick what it is for first.").waitFor({ state: "detached" });
    expect(await name.evaluate((box) => box === document.activeElement)).toBe(true);
    await shot("95-purpose-list");
    await tab.keyboard.press("Enter");
    await tab.getByText("What do you want from this Coffee shops space?").waitFor();
    await tab.getByText("My pick").waitFor();
    await shot("96-purpose-guess");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "the purpose can be changed by the user and by the agent, and survives a reload",
  async () => {
    const server = start("purpose-change");
    const { tab, errors, shot } = await open(server.url, 1280, 800);
    await create(tab, "Laptop", "Decide");
    await tab.getByRole("heading", { name: "What are you choosing?" }).waitFor();
    await fromMenu(tab, "Purpose: Decide");
    await shot("97-purpose-change");
    await tab.getByRole("menuitemradio", { name: /^Research/ }).click();
    await tab.getByText("This space is now for: Research").waitFor();
    await tab.getByRole("heading", { name: "What do you want to find out?" }).waitFor();
    await ask(tab, "Make this a Build space");
    await tab.getByText("From now on we work toward something finished.").waitFor();
    await isFor(tab, "Build");
    await tab.reload();
    await isFor(tab, "Build");

    // A name typed in the switcher still asks what the space is for. Cancel goes back.
    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByLabel("Find a space").fill("Laptop bag");
    await tab.keyboard.press("Enter");
    const name = tab.getByRole("textbox", { name: "Name of the new space" });
    await name.waitFor();
    expect(await name.inputValue()).toBe("Laptop bag");
    // A name that exists opens that space, which keeps its own purpose.
    await create(tab, "laptop", "Learn");
    await tab.getByText("You already have Laptop").waitFor();
    await isFor(tab, "Build");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "a name is kept when the space cannot be made",
  async () => {
    const server = start("purpose-failed");
    const { tab } = await open(server.url, 1280, 800);
    await tab.route("**/api/spaces", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await create(tab, "Drawing", "Create");
    await tab.getByRole("alert").first().waitFor();
    const name = tab.getByRole("textbox", { name: "Name of the new space" });
    expect(await name.inputValue()).toBe("Drawing");
    await tab.unroute("**/api/spaces");
    await name.press("Enter");
    await tab.getByRole("heading", { name: "What are you making?" }).waitFor();
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "the user can read how a subject is taught, and where that comes from (%i wide)",
  async (width, height) => {
    const server = start(`teaching-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "How will you teach me?");
    await tab.getByText("By rules for drawing.").waitFor();
    await fromMenu(tab, "Rules");
    const panel = tab.getByRole("dialog");
    await panel.getByRole("heading", { name: /How Drawing is taught here/ }).waitFor();
    await panel.getByText("Ready made").waitFor();
    await panel.getByText("No source").first().waitFor();
    const link = panel.getByRole("link", { name: "Study: Tracing or copying" });
    expect(await link.getAttribute("href")).toStartWith("https://");
    await shot("98-teaching");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1536, 800],
  [390, 844],
])(
  "a drawing shows how it grew, in a window that uses the screen (%i wide)",
  async (width, height) => {
    const name = `grew-${width}`;
    const store = new Store(join(dir, name));
    const { id: space } = store.createSpace("Drawing", "learn");
    const head = (more: string) => ({
      bytes: new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="900" height="1200" fill="none" stroke="#222" stroke-width="4"><circle cx="150" cy="150" r="100"/><path d="M150 50V330M50 150H250"/>${more}</svg>`,
      ),
      type: "image/svg+xml",
    });
    const jaw = '<path d="M52 170Q60 280 150 340Q240 280 248 170"/>';
    const face = `${jaw}<ellipse cx="105" cy="190" rx="22" ry="14"/><ellipse cx="195" cy="190" rx="22" ry="14"/><path d="M125 285Q150 300 175 285"/>`;
    const draw = (title: string, more: string) =>
      store.saveSource(space, {
        url: null,
        title,
        kind: "image",
        reason: title,
        labels: ["Beginner"],
        folder: null,
        text: title,
        image: head(more),
      }).id;
    const ids = ["", jaw, face].map((more, i) => draw(`My work: front view head ${i + 1}`, more));
    const notes = ["Guidelines only", "The jaw is in, but too wide", "Eyes and mouth are in"];
    ids.forEach((id, i) =>
      store.setVersion(space, ids[0]!, id, { note: notes[i], day: `2026-12-0${i + 1}` }),
    );
    for (const n of [1, 2, 3, 4]) draw(`Hand ${n}`, "");
    const server = start(name);
    const { tab, errors, shot } = await open(server.url, width, height);
    await tab.getByRole("button", { name: "Library, 5" }).click();
    const library = tab.getByRole("dialog", { name: "Library" });
    const card = library.getByRole("button", { name: /front view head 1/ });
    await card.getByText(/Dec 1(, 2026)? to Dec 3(, 2026)? · 3 versions/).waitFor();
    await tab.waitForTimeout(500);
    await shot("grew-1-library");
    expect(await tooWide(tab)).toEqual([]);
    await card.click();
    const item = tab.getByRole("dialog", { name: "My work: front view head 1" });
    const shown = item.getByRole("region", { name: "Versions" }).locator("[aria-current]");
    await item.getByRole("button", { name: /Show Dec 3/ }).waitFor();
    await tab.waitForTimeout(700);
    await shot("grew-2-open");
    expect(await tooWide(tab)).toEqual([]);
    const picture = await item.locator("img").first().boundingBox();
    const versions = await item.getByRole("region", { name: "Versions" }).boundingBox();
    if (width > 768) expect(versions!.x).toBeGreaterThan(picture!.x + 400);

    await item.getByRole("button", { name: /Show Dec 2/ }).click();
    await item.getByRole("button", { name: "Not the same work, take it out" }).click();
    await item.getByText("Taken out.").waitFor();
    // The library changed behind it, and the window stays open.
    await library.getByText("front view head 2").waitFor({ state: "attached" });
    expect(await item.isVisible()).toBe(true);
    expect(store.source(space, ids[1]!)!.versions).toEqual([]);
    await item.getByRole("button", { name: "Undo" }).click();
    await item.getByRole("button", { name: /Show Dec 2/ }).waitFor();
    expect(await shown.count()).toBe(1);

    // A press outside closes one window at a time.
    if (width > 768) {
      await tab.mouse.click(20, 400);
      await item.waitFor({ state: "hidden" });
      expect(await library.isVisible()).toBe(true);
      expect((await library.boundingBox())!.x).toBeGreaterThan(width * 0.14);
      await tab.mouse.click(60, 400);
      await library.waitFor({ state: "hidden" });
      await tab.setViewportSize({ width: 900, height });
      await tab.getByRole("button", { name: "Library, 5" }).click();
      await tab.waitForTimeout(500);
      expect((await library.boundingBox())!.x).toBeGreaterThan(900 * 0.13);
      await tab.mouse.click(30, 400);
      await library.waitFor({ state: "hidden" });
    }
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "Ctrl+P reaches every page, source, skill, model and space without the mouse",
  async () => {
    const store = new Store(join(dir, "keys"));
    const { id: space } = store.createSpace("Drawing", "learn");
    store.createSpace("Japanese", "learn");
    const save = (title: string, text: string) =>
      store.saveSource(space, {
        url: null,
        title,
        kind: "note",
        reason: "To look up",
        labels: [],
        folder: null,
        text,
        image: null,
      });
    save("Basic head", "Start from a ball and cut its sides.");
    save("Eyes", "The iris is hidden by the upper eyelid.");
    const server = start("keys");
    const { tab, errors, shot } = await open(server.url, 1280, 800);
    const keys = tab.keyboard;
    const panel = tab.getByRole("dialog", { name: "Go to anything" });
    const box = tab.getByPlaceholder(/^Ask, or type/);
    await tab.getByRole("button", { name: "Library, 2" }).waitFor();
    await box.click();
    const go = async (text: string, row: RegExp) => {
      await keys.press("Control+p");
      await panel.waitFor();
      await keys.type(text);
      await panel.locator("[data-highlighted]").filter({ hasText: row }).waitFor();
      await keys.press("Enter");
      await panel.waitFor({ state: "hidden" });
    };
    const isIn = (dialog: Locator) => dialog.evaluate((el) => el.contains(document.activeElement));
    await keys.press("Control+p");
    await panel.waitFor();
    await shot("keys-1-empty");
    await keys.press("Escape");
    await panel.waitFor({ state: "hidden" });
    expect(await box.evaluate((el) => el === document.activeElement)).toBe(true);

    // Each page opens over the one before, holds the focus, and gives it back.
    const pages: [string, string][] = [
      ["libr", "Library"],
      ["practice", "Practice"],
      ["cron", "Repeats"],
      ["tables", "Tables"],
      ["feedback", "Feedback"],
      ["workers", "Workers"],
      ["about you", "About you"],
      ["rules", "Rules"],
      ["plans", "Plans"],
      ["usage", "Usage"],
      ["marketplace", "Skills"],
    ];
    const problems: string[] = [];
    for (const [text, name] of pages) {
      await go(text, /./);
      const front = tab.getByRole("dialog").last();
      await front.waitFor();
      await tab.waitForTimeout(450);
      const titles = await tab
        .getByRole("dialog")
        .evaluateAll((all) =>
          all.map(
            (d) =>
              d.getAttribute("aria-labelledby") &&
              document.getElementById(d.getAttribute("aria-labelledby")!)?.textContent,
          ),
        );
      if (titles.length !== 1) problems.push(`${name}: open are ${titles.join(", ")}`);
      if (!(await isIn(front))) problems.push(`${name}: focus is outside (${titles})`);
      for (let i = 0; i < 12; i++) await keys.press("Tab");
      if (!(await isIn(front))) problems.push(`${name}: Tab leaves it`);
    }
    await keys.press("Escape");
    await tab.getByRole("dialog").waitFor({ state: "hidden" });
    await tab.waitForTimeout(200);
    expect(problems).toEqual([]);
    expect(await box.evaluate((el) => el === document.activeElement)).toBe(true);

    await keys.press("Control+p");
    await keys.type("eyelid");
    await panel.getByText("Inside your sources").waitFor();
    await shot("keys-3-inside");
    await keys.press("Enter");
    const source = tab.getByRole("dialog", { name: "Eyes" });
    await source.waitFor();
    await tab.waitForTimeout(500);
    await shot("keys-4-source");
    await go("high effort", /High effort/);
    expect(await source.isVisible()).toBe(true);
    await go("deep res", /Deep research/);
    await source.waitFor({ state: "hidden" });
    await keys.type("About eyes");
    await tab.getByText("High", { exact: true }).first().waitFor();
    await shot("keys-5-skill");
    expect(await tab.getByRole("textbox", { name: "Message" }).inputValue()).toBe("About eyes");

    // One Escape closes one window, and the card that opened it has the focus again.
    await go("libr", /Library/);
    const library = tab.getByRole("dialog", { name: "Library" });
    await library.waitFor();
    const card = library.getByRole("button", { name: /^Eyes/ }).first();
    for (let i = 0; i < 40; i++) {
      if (await card.evaluate((el) => el === document.activeElement)) break;
      await keys.press("Tab");
    }
    await keys.press("Enter");
    await source.waitFor();
    await tab.waitForTimeout(400);
    await keys.press("Escape");
    await source.waitFor({ state: "hidden" });
    expect(await library.isVisible()).toBe(true);
    expect(await card.evaluate((el) => el === document.activeElement)).toBe(true);
    await keys.press("Escape");
    await library.waitFor({ state: "hidden" });

    // What was used last is on top, also after a reload.
    await tab.reload();
    await box.waitFor();
    await keys.press("Control+p");
    await panel.getByText("Recent").waitFor();
    await panel.locator("[data-highlighted]").filter({ hasText: "Library" }).waitFor();
    await shot("keys-2-recent");
    await keys.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await go("japan", /Japanese/);
    await tab.getByText("Japanese").first().waitFor();
    await tab.waitForTimeout(400);
    await keys.type("Hi");
    expect(await box.inputValue()).toBe("Hi");
    await shot("keys-6-space");
    await go("all spaces", /All spaces/);
    await tab.waitForTimeout(300);
    await keys.press("Control+p");
    await panel.waitFor();
    await shot("keys-7-all");
    await keys.type("draw");
    await keys.press("Enter");
    await tab.getByRole("button", { name: "Library, 2" }).waitFor();

    await tab.setViewportSize({ width: 360, height: 740 });
    await tab.getByRole("button", { name: /^More/ }).click();
    await tab.getByRole("menuitem", { name: "Go to anything" }).click();
    await panel.waitFor();
    await tab.waitForTimeout(400);
    expect(await tooWide(tab)).toEqual([]);
    await keys.type("e");
    await tab.waitForTimeout(400);
    expect(await tooWide(tab)).toEqual([]);
    await shot("keys-8-phone");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "the user sees when files cannot reach S3, and that nothing is lost",
  async () => {
    const gone = () => Promise.reject(new StorageError("S3 cannot be reached (Timeout)."));
    const store = new Store(join(dir, "s3"), {
      name: "my-bucket",
      write: gone,
      read: gone,
      size: gone,
      savedAt: gone,
      remove: gone,
    });
    const skills = new Skills(join(dir, "s3", "skills"), standInFetcher);
    skills.enable("interview", false);
    const server = serve({
      store,
      skills,
      agent: standIn(60),
      reader: standInReader,
      look: standInLook,
      page,
      port: 0,
    });
    const { tab, shot } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I can't draw hands");
    await tab.getByRole("button", { name: "Library, 2" }).waitFor();
    await store.files.sync();
    await tab.evaluate(() => window.dispatchEvent(new Event("focus")));
    await tab.getByText("Your files are not in S3 yet").waitFor();
    // The picture is still here, so it still shows.
    const picture = tab.locator("section img").first();
    await picture.waitFor();
    expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await shot("99-s3-away");
    await tab.getByRole("button", { name: /^Usage/ }).click();
    await tab.getByRole("dialog").getByText("S3, my-bucket").waitFor();
    await tab.getByRole("dialog").getByText("6 files").waitFor();
    await shot("99-storage");
    await tab.close();
    await server.stop(true);
    await store.files.stop();
  },
  60_000,
);

test.concurrent(
  "sign in with a password, keep a draft when the sign in ends, and sign out",
  async () => {
    const server = start("locked", 60, false, "a-long-password-1");
    const { tab, errors, shot } = await open(server.url, 390, 844);
    const password = tab.getByLabel("Password", { exact: true });
    const signIn = tab.getByRole("button", { name: "Sign in" });
    await password.waitFor();
    await signIn.click();
    await tab.getByText("Type your password first.").waitFor();
    await password.fill("not-the-password");
    await signIn.click();
    await tab.getByText("That password is not right.").waitFor();
    await shot("lock-1-wrong");
    await password.fill("a-long-password-1");
    await tab.keyboard.press("Enter");
    await create(tab, "Drawing");
    await ask(tab, "I can't draw hands");
    await tab.getByText("A hand is one flat box").waitFor();
    await shot("lock-2-chat");

    // Reloading and a second tab need no password. When the sign in ends elsewhere, what was typed stays.
    await tab.reload();
    await tab.getByRole("textbox").fill("half a question");
    const cookies = await tab.context().cookies();
    await tab.context().clearCookies();
    await tab.getByRole("textbox").press("Enter");
    await password.waitFor();
    await password.fill("a-long-password-1");
    await signIn.click();
    // The password box counts as a text box too, until it is gone.
    await password.waitFor({ state: "detached" });
    await tab.getByRole("textbox").waitFor();
    expect(await tab.getByRole("textbox").inputValue()).toBe("half a question");
    expect(cookies).toHaveLength(1);

    await fromMenu(tab, "About you");
    await shot("lock-3-sign-out");
    await tab.getByRole("button", { name: "Sign out on this device" }).click();
    await password.waitFor();
    expect(await tab.evaluate(() => localStorage.length)).toBe(0);
    expect(errors.filter((e) => !/40[13]/.test(e))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "an error page from the web server in front does not end the live answers",
  async () => {
    const server = start("behind-proxy");
    const { tab } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await tab.route("**/events", (route) => route.fulfill({ status: 502, body: "Bad gateway" }));
    await tab.reload();
    await tab.getByText("No connection to Co-Bench").waitFor();
    await tab.unroute("**/events");
    await tab.getByText("No connection to Co-Bench").waitFor({ state: "detached" });
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "several pasted pictures arrive together and stay one group",
  async () => {
    const server = start("paste");
    const { tab, errors, shot } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    const paste = (sizes: [number, number][]) =>
      tab.evaluate(async (all) => {
        const data = new DataTransfer();
        for (const [i, [width, height]] of all.entries()) {
          const canvas = Object.assign(document.createElement("canvas"), { width, height });
          const draw = canvas.getContext("2d")!;
          draw.fillStyle = `hsl(${i * 50} 60% 60%)`;
          draw.fillRect(0, 0, width, height);
          draw.fillStyle = "white";
          draw.beginPath();
          draw.arc(width / 2, height * 0.3, 60, 0, 7);
          draw.fill();
          const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!)));
          data.items.add(new File([blob], `picture-${i}.png`, { type: "image/png" }));
        }
        document
          .querySelector("textarea")!
          .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
      }, sizes);
    const chips = tab.getByRole("list", { name: "Attachments" }).getByRole("listitem");
    const send = async (count: number, end: string) => {
      expect(await chips.count()).toBe(count);
      await tab.getByRole("textbox").fill("Which one is easier?");
      await tab.keyboard.press("Enter");
      await tab.getByRole("group", { name: `${count} pictures` }).waitFor();
      await tab.getByText(`${end} (image).`).waitFor();
    };
    const wide: [number, number] = [800, 450];
    const tall: [number, number] = [400, 800];
    await paste([wide, tall]);
    await send(2, "picture-1.png");
    const group = await tab.getByRole("group", { name: "2 pictures" }).boundingBox();
    expect(group!.height).toBeLessThan(200);
    await shot("101-two-pictures");
    await paste([wide, tall, wide, tall]);
    await paste([tall, wide, wide, tall]);
    await send(8, "picture-3.png");
    await shot("102-eight-pictures");
    // The pictures behind "+2" are reached from there.
    await tab.getByRole("button", { name: "View picture-1.png and 2 more" }).click();
    await tab.getByRole("dialog").waitFor();
    // Keys count once the picture has landed.
    await tab.waitForTimeout(700);
    await tab.keyboard.press("ArrowRight");
    await tab.getByRole("dialog", { name: "Photo 7 of 8" }).waitFor();
    await tab.keyboard.press("Escape");
    await tab.getByRole("dialog").waitFor({ state: "detached" });

    // Firefox hides the other files, so the page says how to add them.
    await tab.evaluate(() =>
      Object.defineProperty(navigator, "userAgent", { value: "Gecko/20100101 Firefox/147.0" }),
    );
    await paste([wide]);
    await tab.getByText("Firefox pastes one file at a time.").waitFor();
    await shot("103-firefox");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "queue prompts with files, edit and cancel them, and go on after Stop (%i wide)",
  async (width, height) => {
    const server = start(`queue-${width}`, 900);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    const box = tab.getByRole("textbox", { name: "Message" });
    const list = tab.getByRole("region", { name: "Waiting prompts" });
    const send = async (text: string) => {
      await box.fill(text);
      await tab.keyboard.press("Enter");
    };
    const picture = await tab.screenshot();
    // Long enough that it still runs when Stop is pressed, also on a busy computer.
    await send(`Help me with ${"hands and ".repeat(150)}feet`);
    await tab.getByRole("button", { name: "Stop generating" }).waitFor();
    // Sending with the button while an answer runs, with a picture.
    await tab
      .locator('input[type="file"]')
      .setInputFiles([{ name: "sketch.png", mimeType: "image/png", buffer: picture }]);
    await box.fill("Tell me more about my sketch");
    await tab.getByRole("button", { name: "Add to the queue" }).click();
    await list.getByRole("img", { name: "sketch.png" }).waitFor();
    expect(await box.inputValue()).toBe("");
    const long = `Tell me more ${"about every finger ".repeat(40)}`.trim();
    await send(long);
    await send("Help me with feet");
    await list.getByText("3 waiting").waitFor();
    await shot("110-queue");
    await tab.getByRole("button", { name: "Stop generating" }).click();
    await list.getByText("Paused, because you stopped the answer.").waitFor();

    // Another tab shows the same list, and so does this one after a reload.
    const other = await browser.newPage();
    await other.goto(server.url.href);
    await other.getByText("Paused, because you stopped the answer.").waitFor();
    await list.getByRole("button", { name: `Cancel: ${long.slice(0, 60)}` }).click();
    await tab.getByText("Prompt canceled").waitFor();
    await other.getByText(long).waitFor({ state: "detached" });
    await tab.getByRole("button", { name: "Undo" }).click();
    await other.getByText(long).waitFor();
    await list.getByRole("button", { name: `Cancel: ${long.slice(0, 60)}` }).click();
    await other.getByText(long).waitFor({ state: "detached" });
    await other.close();

    await list.getByRole("button", { name: "Edit: Tell me more about my sketch" }).click();
    const editor = tab.getByRole("textbox", { name: "Edit the waiting prompt" });
    await editor.fill("Tell me more about my hand");
    await tab.reload();
    await list.getByRole("button", { name: "Edit: Tell me more about my sketch" }).click();
    expect(await editor.inputValue()).toBe("Tell me more about my hand");
    await list
      .locator('input[type="file"]')
      .setInputFiles([
        { name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("Palm first") },
      ]);
    await shot("111-edit");
    const save = tab.getByRole("button", { name: "Save" });
    expect(await save.innerText()).toBe("");
    await save.click();
    await list.getByText("Tell me more about my hand").waitFor();
    await list.getByText("plan.txt").waitFor();
    await shot("112-paused");
    await list.getByRole("button", { name: "Continue" }).click();
    await tab.getByText("You said: Tell me more about my hand").waitFor();
    await tab.getByText("You said: Help me with feet").waitFor();
    await list.waitFor({ state: "detached" });
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "a waiting prompt starts without moving the page away from the answer being read",
  async () => {
    const server = start("reading", 60);
    const { tab } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, `Tell me more\n${"one finger at a time\n".repeat(60)}`);
    await tab.getByRole("button", { name: "Stop generating" }).waitFor();
    await ask(tab, "Help me with feet");
    const scroller = tab.locator("[data-conversation]");
    const before = await scroller.evaluate((e) => e.scrollTop);
    const next = tab.getByRole("button", { name: "See the next answer" });
    await next.waitFor();
    expect(await scroller.evaluate((e) => e.scrollTop)).toBe(before);
    await next.click();
    await next.waitFor({ state: "detached" });
    expect(await scroller.evaluate((e) => e.scrollTop)).toBeGreaterThan(before);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "a task that stays open is asked about when the space opens (%i wide)",
  async (width, height) => {
    const name = `stuck-${width}`;
    const server = start(name, 60, true);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    await skip.click();
    await tab.getByRole("heading", { name: "What can you do today?" }).waitFor();
    await skip.click();
    await tab.getByRole("button", { name: "Use this plan" }).click();
    await tab.getByRole("button", { name: "Plans, 0%" }).waitFor();
    const question = tab.getByRole("region", { name: "Are you stuck?" });
    const comeBack = async (days: number) => {
      const db = new Database(join(dir, name, "library.db"));
      db.run("UPDATE plans SET movedAt = ?", [
        new Date(Date.now() - days * 86_400_000).toISOString(),
      ]);
      db.close();
      await tab.reload();
      await tab.getByRole("button", { name: /^Plans, \d+%/ }).waitFor();
    };
    await comeBack(6);
    expect(await question.count()).toBe(0);
    await comeBack(8);
    await question.getByText("You ticked nothing for 8 days.").waitFor();
    await shot("120-stuck");

    // Asking something else first puts it off until the next visit. It is not lost.
    await ask(tab, "Tell me more about pens");
    await tab.getByText("You said: Tell me more about pens").waitFor();
    expect(await question.count()).toBe(0);
    await tab.reload();
    await question.waitFor();

    // A second window that answered already takes the question away here too.
    const second = await browser.newPage();
    await second.goto(server.url.href);
    await second.getByRole("region", { name: "Are you stuck?" }).waitFor();
    await question.getByRole("button", { name: "Too hard" }).click();
    await tab.getByText(/You said: This task is too hard for me: Draw 20/).waitFor();
    await second.getByText(/You said: This task is too hard for me: Draw 20/).waitFor();
    expect(await second.getByRole("region", { name: "Are you stuck?" }).count()).toBe(0);
    await second.close();
    await comeBack(20);
    expect(await question.count()).toBe(0);

    await tab.getByRole("button", { name: /^Plans, \d+%/ }).click();
    const panel = tab.getByRole("dialog", { name: "Roadmap" });
    await shot("121-stuck-button");
    await panel.getByRole("checkbox", { name: /Draw 20/ }).click();
    await panel.getByRole("button", { name: "I'm stuck" }).click();
    await tab.getByText("You said: I'm stuck on this task: Draw 10 boxes").waitFor();

    await comeBack(8);
    await question.getByText(/Draw 10 boxes/).waitFor();
    await question.getByRole("button", { name: "I did it" }).click();
    await question.waitFor({ state: "detached" });
    await comeBack(8);
    await question.getByRole("button", { name: "Do not ask about this task again" }).click();
    await question.waitFor({ state: "detached" });
    await comeBack(8);
    expect(await question.count()).toBe(0);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "work is reviewed on its task, and the user ticks it (%i wide)",
  async (width, height) => {
    const server = start(`review-${width}`, 60, true);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    await skip.click();
    await tab.getByRole("heading", { name: "What can you do today?" }).waitFor();
    await skip.click();
    await tab.getByRole("button", { name: "Use this plan" }).click();
    const openRoadmap = tab.getByRole("button", { name: /^Plans, \d+%/ });
    await openRoadmap.click();
    const panel = tab.getByRole("dialog", { name: "Roadmap" });
    // What was typed before stays, and picking another task does not pile up.
    await panel.getByRole("button", { name: "Review my work" }).click();
    await panel.waitFor({ state: "hidden" });
    await openRoadmap.click();
    await panel.getByRole("button", { name: "Review my work" }).click();
    await tab.getByText("Attach a photo, or paste your text or code.").first().waitFor();
    const box = tab.getByRole("textbox");
    expect(await box.inputValue()).toBe("Review my work: Draw 20 straight lines. ");
    await box.press("Enter");
    await tab.getByText("I can't judge what I don't see.").waitFor();

    const picture = { mimeType: "image/png", buffer: await tab.screenshot() };
    const review = async (name: string) => {
      await tab
        .locator('input[type="file"]')
        .first()
        .setInputFiles({ name, ...picture });
      await tab.getByRole("button", { name: /^Remove/ }).waitFor();
      await ask(tab, "Review my work: Draw 20 straight lines. Is it good?");
    };
    // What the user thinks goes along, and stays through a reload.
    await box.fill("Review my work: Draw 20 straight lines. Is it good?");
    const own = tab.getByRole("region", { name: "Your own view" });
    await own.getByRole("button", { name: "Partly there" }).click();
    await own.getByRole("textbox").fill("The lines wobble");
    await shot("129-own-view");
    expect(await tooWide(tab)).toEqual([]);
    await tab.reload();
    await own.getByRole("button", { name: "Partly there", pressed: true }).waitFor();
    expect(await own.getByRole("textbox").inputValue()).toBe("The lines wobble");
    await tab
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: "first.png", ...picture });
    await tab.getByRole("button", { name: /^Remove first/ }).waitFor();
    await box.last().press("Enter");
    await own.waitFor({ state: "detached" });
    const card = tab.locator('section[aria-label="Draw 20 straight lines"]');
    await card.getByText("Nothing yet.").waitFor();
    const both = card.getByRole("region", { name: "Both views" });
    await both.getByText("The lines wobble").waitFor();
    await both.getByText("You were kinder than the agent.").waitFor();
    expect(await both.getByText("Not yet", { exact: true }).count()).toBe(1);
    await tab.getByText("The boxes look bent.").waitFor();
    expect(await card.getByRole("button", { name: "Tick this task" }).count()).toBe(0);
    await shot("130-not-yet");

    await tab.reload();
    await review("second.png");
    await tab.getByText("This is good enough.").waitFor();
    await card.last().getByText("Better. Last time the far edges spread apart.").waitFor();
    await shot("131-good-enough");
    await openRoadmap.click();
    await panel.getByText("Good enough", { exact: true }).first().waitFor();
    await panel.getByRole("button", { name: /^See .*Not yet$/ }).click();
    await panel.getByText("Nothing yet.").waitFor();
    await shot("132-on-the-task");
    await panel.getByRole("button", { name: "View second.png" }).click();
    await tab.waitForTimeout(400);
    await shot("133-picture");
    await tab.keyboard.press("Escape");
    await panel.getByRole("button", { name: "Close" }).click();
    await panel.waitFor({ state: "hidden" });
    // The agent never ticks after a review.
    await tab.getByRole("button", { name: "Plans, 0%" }).waitFor();
    await card.last().getByRole("button", { name: "Tick this task" }).click();
    await card.last().getByText("Ticked on your plan.").waitFor();
    await tab.getByRole("button", { name: "Plans, 25%" }).waitFor();

    // All of it is on one page, the newest first, with the time of this device.
    await fromMenu(tab, "Feedback");
    const feedback = tab.getByRole("dialog", { name: "Feedback" });
    await feedback
      .getByText(/^Today \d\d:\d\d · /)
      .first()
      .waitFor();
    const lines = feedback.getByRole("listitem");
    expect(await lines.count()).toBe(3);
    await lines.first().getByText("Done", { exact: true }).waitFor();
    await feedback.getByText("You were kinder").waitFor();
    await lines.last().getByRole("button", { name: "See the reasons" }).click();
    await lines.last().getByText("The lines wobble").waitFor();
    await shot("134-feedback");
    expect(await tooWide(tab)).toEqual([]);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  40_000,
);

test.concurrent(
  "all of an answer is bright, and what matters is marked",
  async () => {
    const server = start("readable");
    const { tab, errors, shot } = await open(server.url, 390, 844);
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "Show me how to draw a hand");
    // The text is replaced while it grows, and a card can only be saved once the answer is done.
    await tab.getByRole("button", { name: "Save" }).waitFor();
    const bold = tab.locator("main strong").first();
    const [own, around] = await bold.evaluate((el) => [
      getComputedStyle(el).color,
      getComputedStyle(el.parentElement!).color,
    ]);
    expect(around).toBe("rgb(237, 237, 237)");
    expect(own).toBe("rgb(122, 167, 232)");
    await shot("140-readable");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  30_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "files and links the user adds are in the library right away (%i wide)",
  async (width, height) => {
    const server = start(`add-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await tab.getByRole("button", { name: /^Library/ }).click();
    await shot("add-1-empty");
    await tab.getByRole("button", { name: "Add files or a link" }).click();
    const fixtures = join(import.meta.dir, "../test/fixtures");
    const [chooser] = await Promise.all([
      tab.waitForEvent("filechooser"),
      tab.getByRole("button", { name: "Choose files" }).click(),
    ]);
    await chooser.setFiles(
      ["hands.pdf", "scan.pdf", "locked.pdf"].map((name) => join(fixtures, name)),
    );
    const list = tab.getByRole("list", { name: "Files you added" });
    await list.getByText(/locked with a password/).waitFor();

    const link = tab.getByRole("textbox", { name: "Link" });
    await link.fill("https://example.com/nowhere");
    await tab.getByRole("button", { name: "Save link" }).click();
    await tab.getByText(/This link could not be saved/).waitFor();
    expect(await link.inputValue()).toBe("https://example.com/nowhere");
    await shot("add-2-files");

    // The same file again stays one source.
    const [again] = await Promise.all([
      tab.waitForEvent("filechooser"),
      tab.getByRole("button", { name: "Choose files" }).click(),
    ]);
    await again.setFiles(join(fixtures, "hands.pdf"));
    await tab.getByText("Already in your library").waitFor();
    await tab.getByRole("button", { name: "Back to the library" }).click();
    await tab.getByRole("button", { name: /^scan/ }).waitFor();
    expect(await tab.getByRole("button", { name: /^hands/ }).count()).toBe(1);
    await shot("add-3-library");

    await tab.getByRole("button", { name: /^hands/ }).click();
    await shot("add-4-open");
    await tab.getByRole("button", { name: "Read the text" }).click();
    const second = tab.getByRole("region", { name: "Page 2" });
    await second.getByText("Knuckles sit on a curve").waitFor();
    await second.getByRole("button", { name: "See the page" }).click();
    const picture = second.getByRole("button", { name: "View Page 2 of hands" });
    await tab.waitForFunction(() =>
      [...document.querySelectorAll<HTMLImageElement>('[aria-label="Page 2"] img')].some(
        (i) => i.naturalWidth > 500,
      ),
    );
    await picture.scrollIntoViewIfNeeded();
    await shot("add-5-read");

    // The file itself opens in the browser's own viewer.
    const space = (await (await fetch(new URL("/api/spaces", server.url))).json()) as {
      id: string;
    }[];
    const view = await (await fetch(new URL(`/api/spaces/${space[0]!.id}`, server.url))).json();
    const hands = (view as { sources: { id: string; title: string }[] }).sources.find(
      (s) => s.title === "hands",
    );
    const file = await fetch(
      new URL(`/api/spaces/${space[0]!.id}/sources/${hands!.id}/original`, server.url),
    );
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(file.headers.get("content-disposition")).toStartWith("inline");
    // The browser itself logs the two refusals.
    expect(errors.filter((e) => !/status of (400|502)/.test(e))).toEqual([]);
    await tab.close();
    void server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [360, 780],
])(
  "anything Co-Bench shows can be asked about without a screenshot (%i wide)",
  async (width, height) => {
    const server = start(`about-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    // Set once: one that is set right before a request can come too late for it.
    let offline = false;
    await tab.route("**/ask", (route) => (offline ? route.abort() : route.continue()));
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    const box = tab.getByRole("textbox", { name: /message/i });
    const tags = tab.getByRole("list", { name: "Attachments" }).getByRole("listitem");
    const library = tab.getByRole("dialog", { name: "Library" });
    const tagged = async (...names: (string | RegExp)[]) => {
      for (const name of names) await tags.filter({ hasText: name }).waitFor();
      await tab.waitForFunction((n) => {
        const list = document.querySelector('ul[aria-label="Attachments"]');
        return (list?.children.length ?? 0) === n;
      }, names.length);
      // The panel that was open is gone, and the user can type.
      await tab.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
      expect(await library.count()).toBe(0);
    };

    await ask(tab, "I can't draw hands");
    await tab.getByRole("button", { name: "Library, 2" }).click();
    await library.getByRole("button", { name: "Add", exact: true }).click();
    const [chooser] = await Promise.all([
      tab.waitForEvent("filechooser"),
      library.getByRole("button", { name: "Choose files" }).click(),
    ]);
    await chooser.setFiles(join(import.meta.dir, "../test/fixtures/hands.pdf"));
    await library.getByRole("button", { name: "Back to the library" }).click();

    // 1. An opened source.
    await library.getByRole("button", { name: /^hands/ }).click();
    await shot("about-1-source");
    await tab.getByRole("button", { name: "Ask about this" }).click();
    await tagged(/^hands/);
    // The same thing twice stays one tag. It also outlives a reload.
    await tab.getByRole("button", { name: "Library, 3" }).click();
    await library.getByRole("button", { name: /^hands/ }).click();
    await tab.getByRole("button", { name: "Ask about this" }).click();
    await tagged(/^hands/);

    // 4. One page, from the text and from the large view.
    await tab.getByRole("button", { name: "Library, 3" }).click();
    await library.getByRole("button", { name: /^hands/ }).click();
    await tab.getByRole("button", { name: "Read the text" }).click();
    const second = tab.getByRole("region", { name: "Page 2" });
    await second.getByRole("button", { name: "Ask about it" }).click();
    await tagged(/^hands/, "Page 2, hands");
    await tab.getByRole("button", { name: "Library, 3" }).click();
    await library.getByRole("button", { name: /^hands/ }).click();
    await tab.getByRole("button", { name: "View Page 1 of hands" }).last().click();
    const viewer = tab.getByRole("dialog", { name: /Photo 1 of/ });
    await viewer.getByRole("button", { name: "Ask about this" }).waitFor();
    await shot("about-2-page");
    await viewer.getByRole("button", { name: "Ask about this" }).click();
    await tagged(/^hands/, "Page 2, hands", "Page 1, hands");

    // 5. Highlighted text in a source.
    await tab.getByRole("button", { name: "Library, 3" }).click();
    await library.getByRole("button", { name: /^hands/ }).click();
    await tab.getByRole("button", { name: "Read the text" }).click();
    const passage = second.getByText("Knuckles sit on a curve");
    await passage.scrollIntoViewIfNeeded();
    await passage.selectText();
    await tab.getByRole("toolbar", { name: "Highlighted text" }).waitFor();
    await shot("about-3-highlight");
    await tab
      .getByRole("toolbar", { name: "Highlighted text" })
      .getByRole("button", { name: "Ask about this" })
      .click();
    await tagged(/^hands/, "Page 2, hands", "Page 1, hands", /Knuckles sit on a curve/);
    await tab.reload();
    await tags.nth(3).waitFor();
    await box.fill("Why a curve?");
    await shot("about-4-tags");
    await tab.keyboard.press("Enter");
    await tab.getByText("You asked about 4:").waitFor();
    await tab.getByText(/The source "hands".*Open it with read_source/).waitFor();
    await tab.getByText(/Exactly page 2 of "hands".*\[seen\]/).waitFor();
    await tab.getByText(/A passage from page 2 of "hands".*Knuckles/).waitFor();
    expect(await tags.count()).toBe(0);
    await shot("about-5-answer");
    const sent = tab.getByRole("list", { name: "Asked about" });
    await sent.getByRole("button", { name: "Page 2, hands" }).click();
    await tab.getByRole("region", { name: "Page 2" }).waitFor();
    await tab.keyboard.press("Escape");

    // 3. A step, also with "I'm stuck here", and highlighted text in an answer.
    await ask(tab, "Show me how to draw a hand");
    const steps = tab.getByRole("region", { name: "Hand from boxes" });
    await steps.getByRole("button", { name: "Ask about this" }).first().click();
    await tagged(/^Step 1/);
    await shot("about-6-step");
    const said = tab.getByText("Draw each step before you open the next.");
    await said.scrollIntoViewIfNeeded();
    await said.selectText();
    await tab
      .getByRole("toolbar", { name: "Highlighted text" })
      .getByRole("button", { name: "Ask about this" })
      .click();
    await tagged(/^Step 1/, /^A hand is one flat box/);
    // Only the tags are enough. What waits in line can lose one.
    await tab.getByRole("button", { name: /^Send/ }).click();
    await tab.getByText("You asked about 2:").waitFor();
    await tab.getByText(/A passage from this conversation/).waitFor();
    await steps.getByRole("button", { name: "I'm stuck here" }).first().click();
    await sent
      .last()
      .getByText(/^Step 1/)
      .waitFor();

    // 2. Several from the library.
    await tab.getByRole("button", { name: "Library, 3" }).click();
    await library.getByRole("button", { name: "Select several" }).click();
    await shot("about-7-start");
    expect(await library.getByRole("button", { name: "Ask about these" }).isDisabled()).toBe(true);
    await library.getByRole("checkbox", { name: "hands", exact: true }).click();
    await library
      .getByRole("button", { name: /^Hands/ })
      .first()
      .click();
    // A press anywhere on the card ticks it.
    await library.getByText("Hands built from boxes").last().click({ force: true });
    await library.getByText("2 selected").waitFor();
    await shot("about-7-select");
    await library.getByRole("button", { name: "Ask about these" }).click();
    await tagged(/^hands/, /boxes/);
    for (const _ of [1, 2])
      await tags
        .first()
        .getByRole("button", { name: /^Remove/ })
        .click();

    // 6. With @, which stays an @ when nothing is picked.
    await box.pressSequentially("Mail a@b or ");
    await tab.keyboard.press("@");
    const picker = tab.getByRole("dialog", { name: "Sources" });
    await picker.getByRole("option", { name: /^hands/ }).waitFor();
    await shot("about-8-at");
    await tab.keyboard.press("Escape");
    await picker.waitFor({ state: "detached" });
    await tab.waitForFunction(() => document.querySelector("textarea")?.value === "Mail a@b or @");
    await tab.keyboard.press("Backspace");
    await tab.keyboard.press("@");
    await picker.getByRole("option", { name: /^hands/ }).click();
    await tagged(/^hands/);
    expect(await box.inputValue()).toBe("Mail a@b or ");

    // A waiting question keeps its tags, and they can be taken off.
    await box.fill("Why this one?");
    offline = true;
    await tab.keyboard.press("Enter");
    // A question that did not get through comes back with its tags.
    await tab.waitForFunction(() => document.querySelector("textarea")?.value === "Why this one?");
    await tagged(/^hands/);
    expect(errors.filter((e) => !e.includes("ERR_FAILED"))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "what a waiting question is about can be changed, and stays with a question that is asked again",
  async () => {
    const server = start("about-queue", 600);
    const { tab, errors, shot } = await open(server.url, 360, 780);
    await create(tab, "Drawing");
    await ask(tab, "I can't draw hands");
    await tab.getByRole("button", { name: "Library, 2" }).waitFor();
    const tags = tab.getByRole("list", { name: "Attachments" }).getByRole("listitem");
    const list = tab.getByRole("region", { name: "Waiting prompts" });
    const pick = async (nth: number, tagged: number) => {
      await tool(tab, "Sources");
      await tab.getByRole("dialog", { name: "Sources" }).getByRole("option").nth(nth).click();
      await tags.nth(tagged - 1).waitFor();
    };
    await tab.getByRole("button", { name: "Stop generating" }).waitFor({ state: "detached" });
    await ask(tab, `Help me with ${"hands and ".repeat(150)}feet`);
    await pick(0, 1);
    await pick(1, 2);
    await tab.getByRole("button", { name: "Add to the queue" }).click();
    await tab.getByRole("button", { name: "Stop generating" }).click();
    await list.getByText("Paused, because you stopped the answer.").waitFor();
    await shot("about-9-queue");
    await list.getByRole("button", { name: /^Edit: / }).click();
    await list
      .getByRole("button", { name: /^Remove/ })
      .first()
      .click();
    await tab.getByRole("textbox", { name: "Edit the waiting prompt" }).fill("The plan is used up");
    await shot("about-10-edit");
    await tab.getByRole("button", { name: "Save" }).click();
    await list.getByText("The plan is used up").waitFor();
    await list.getByRole("button", { name: "Continue" }).click();
    await list.waitFor({ state: "detached" });
    const sent = tab.getByRole("list", { name: "Asked about" });
    await sent.waitFor();
    expect(await sent.getByRole("listitem").count()).toBe(1);
    await tab.getByRole("button", { name: "Ask again" }).click();
    await sent.nth(1).waitFor();
    expect(await sent.nth(1).innerText()).toBe(await sent.nth(0).innerText());

    // Ten is the most, and the page says so.
    await tab.evaluate(() => {
      const id = localStorage.getItem("co-bench:space");
      const ten = Array.from({ length: 10 }, (_, i) => ({
        kind: "text",
        title: `Line ${i}`,
        sourceId: null,
        picture: null,
        text: `Line ${i}`,
      }));
      localStorage.setItem(`co-bench:about:${id}`, JSON.stringify(ten));
    });
    await tab.reload();
    await tags.nth(9).waitFor();
    await tool(tab, "Sources");
    await tab.getByRole("dialog", { name: "Sources" }).getByRole("option").first().click();
    await tab.getByText("You can ask about 10 things at once").waitFor();
    expect(await tags.count()).toBe(10);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "an upload goes on in another space, and one that lost its connection can be tried again",
  async () => {
    const server = start("add-away");
    const { tab } = await open(server.url, 1280, 800);
    await create(tab, "Drawing");
    let fail = true;
    let arrive = () => {};
    const waiting = new Promise<void>((resolve) => (arrive = resolve));
    await tab.route("**/add/file", async (route) => {
      if (fail) return route.abort();
      await waiting;
      await route.continue();
    });
    await tab.getByRole("button", { name: /^Library/ }).click();
    // Dropped on the open library, before anything was pressed.
    const data = await tab.evaluateHandle(() => {
      const files = new DataTransfer();
      files.items.add(new File(["Boxes first"], "notes.md", { type: "text/markdown" }));
      return files;
    });
    await tab.dispatchEvent("[role=dialog]", "dragenter", { dataTransfer: data });
    const zone = tab.locator("[data-slot=dropzone]");
    await zone.dispatchEvent("dragenter", { dataTransfer: data });
    await zone.dispatchEvent("drop", { dataTransfer: data });
    const list = tab.getByRole("list", { name: "Files you added" });
    await list.getByText(/connection was lost/).waitFor();
    fail = false;
    await list.getByRole("button", { name: /retry|try again/i }).click();

    await tab.keyboard.press("Escape");
    await tab.getByRole("combobox", { name: "Space" }).click();
    await tab.getByRole("combobox", { name: "Find a space" }).fill("Anatomy");
    await tab.keyboard.press("Enter");
    await create(tab, "Anatomy");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    arrive();
    await tab.waitForTimeout(500);
    const spaces = (await (await fetch(new URL("/api/spaces", server.url))).json()) as {
      id: string;
      name: string;
    }[];
    const counts = await Promise.all(
      spaces.map(async ({ id, name }) => {
        const view = await (await fetch(new URL(`/api/spaces/${id}`, server.url))).json();
        return [name, (view as { sources: unknown[] }).sources.length];
      }),
    );
    expect(Object.fromEntries(counts)).toEqual({ Drawing: 1, Anatomy: 0 });
    await tab.close();
    void server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "a table is filled from the chat and by hand, and shows a chart (%i wide)",
  async (width, height) => {
    const phone = width < 640;
    const server = start(`tables-${width}`);
    const store = new Store(join(dir, `tables-${width}`));
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    // This space does not look for jobs.
    await tab.getByRole("button", { name: "More", exact: true }).click();
    await tab.getByRole("menuitem", { name: "Tables" }).waitFor();
    expect(await tab.getByRole("menuitem", { name: "Jobs" }).count()).toBe(0);
    await tab.getByRole("menuitem", { name: "Tables" }).click();
    const panel = tab.getByRole("dialog");
    await panel.getByText("No tables yet").waitFor();
    await shot("tables-0-empty");
    await panel.getByRole("button", { name: "Ask the agent for one" }).click();
    await tab.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
    expect(await tab.getByRole("textbox").inputValue()).toStartWith("Make me a table");

    await tab.getByRole("textbox").fill("");
    await ask(tab, "Keep a log of my drawing");
    const card = tab.getByRole("region", { name: "Drawing log" });
    await card.getByText("New table, 6 rows").waitFor();
    await ask(tab, "Log 30 minutes of faces, with a chart");
    await card.last().getByText("1 row added").waitFor();
    await card.last().getByText("35 min").first().waitFor();
    await card.last().scrollIntoViewIfNeeded();
    await shot("tables-1-card");
    expect(await tooWide(tab)).toEqual([]);

    await card.last().getByRole("button", { name: "Open" }).click();
    await panel.getByText("7 rows").waitFor();
    await panel.getByText("New", { exact: true }).waitFor();
    await shot("tables-2-open");
    expect(await tooWide(tab)).toEqual([]);

    const toast = (text: string) => tab.getByText(text, { exact: true });
    const undo = () => tab.getByRole("button", { name: "Undo" }).last();
    const saved = () => store.tables(store.spaces()[0]!.id)[0]!;
    const cell = (row: string, column: string) => {
      const { columns, rows } = saved();
      const id = columns.find((c) => c.name === column)?.id ?? "";
      return rows.find((r) => r.cells[columns[0]!.id] === row)?.cells[id];
    };
    const form = tab.getByRole("dialog").last();
    if (phone) {
      await panel.getByRole("button", { name: /^Open hand/ }).click();
      await form.getByLabel("Minutes").fill("a lot");
      await form.getByRole("button", { name: "Save" }).click();
      await form.getByText('"Minutes" takes a number').waitFor();
      await form.getByLabel("Minutes").fill("50");
      await form.getByRole("checkbox", { name: "Keep" }).click();
      await shot("tables-3-form");
      expect(await tooWide(tab)).toEqual([]);
      await form.getByRole("button", { name: "Save" }).click();
      await toast("Saved").waitFor();
    } else {
      await panel.getByRole("button", { name: "Minutes, Open hand: 35 min" }).click();
      const field = panel.getByRole("textbox", { name: "Minutes, Open hand" });
      await field.fill("a lot");
      await field.press("Enter");
      await panel.getByText('"Minutes" takes a number').waitFor();
      await shot("tables-3-wrong");
      await field.fill("50");
      await field.press("Enter");
      await toast("Changed Minutes").waitFor();
      await panel.getByRole("checkbox", { name: "Keep, Open hand" }).click();
      await toast("Changed Keep").waitFor();
      // Escape leaves the cell as it was, and the panel open.
      await panel.getByRole("button", { name: "What, Open hand: Open hand" }).click();
      await tab.keyboard.type("Nothing");
      await tab.keyboard.press("Escape");
      await panel.getByRole("button", { name: "What, Open hand: Open hand" }).waitFor();
      // The user's own column, by choosing.
      await panel.getByRole("button", { name: "Felt, Face from below: empty" }).click();
      await tab.getByRole("option", { name: "Easy" }).click();
      await toast("Changed Felt").waitFor();
      expect(cell("Face from below", "Felt")).toBe("Easy");
    }
    expect([cell("Open hand", "Minutes"), cell("Open hand", "Keep")]).toEqual([50, true]);

    await panel.getByRole("button", { name: "Add a row" }).click();
    if (phone) {
      await form.getByRole("button", { name: "Save" }).click();
      await form.getByText('Fill in "What"').waitFor();
      await form.getByLabel("What").fill("Feet");
      await form.getByLabel("Minutes").fill("10");
      await form.getByRole("button", { name: "Save" }).click();
    } else {
      await panel.getByRole("textbox", { name: "What, new row" }).fill("Feet");
      await tab.keyboard.press("Tab");
      await tab.keyboard.press("Tab");
      await panel.getByRole("textbox", { name: "Minutes, Feet" }).fill("10");
      await tab.keyboard.press("Enter");
    }
    await panel.getByText("8 rows").waitFor();
    await until(() => cell("Feet", "Minutes") === 10);
    if (phone) {
      await panel.getByRole("button", { name: /^Feet/ }).click();
      await form.getByRole("button", { name: "Delete" }).click();
    } else await panel.getByRole("button", { name: "Delete Feet" }).click();
    await toast("Deleted Feet").waitFor();
    await panel.getByText("7 rows").waitFor();
    await undo().click();
    await panel.getByText("8 rows").waitFor();
    expect(cell("Feet", "Minutes")).toBe(10);

    if (!phone) {
      await panel.getByRole("button", { name: "Minutes", exact: true }).click();
      const first = panel.getByRole("row").nth(1);
      await first.getByText("50 min").waitFor();
      await shot("tables-4-sorted");
    }
    await panel.getByRole("searchbox").fill("boxes");
    await panel.getByText("2 rows").waitFor();
    await panel.getByText("15 min to 20 min").waitFor();
    await panel.getByRole("searchbox").fill("nothing like it");
    await panel.getByText("No row fits").waitFor();
    await panel.getByRole("searchbox").fill("");
    await panel.getByRole("button", { name: /^Hands/ }).click();
    await panel.getByText("3 rows").waitFor();
    await panel.getByRole("button", { name: /^Hands/ }).click();

    await panel.getByRole("button", { name: "Columns" }).click();
    await panel.getByRole("button", { name: "Add a column" }).click();
    await panel.getByLabel("Name of the column").fill("what");
    await panel.getByText("There is a column with this name").waitFor();
    await panel.getByLabel("Name of the column").fill("Paper");
    await panel.getByRole("button", { name: "Choice", exact: true }).click();
    await panel.getByLabel("The choices, with a comma between").fill("A4, A3");
    await shot("tables-5-column");
    expect(await tooWide(tab)).toEqual([]);
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await toast("Added Paper").waitFor();
    await panel.getByRole("button", { name: "Delete the column Paper" }).click();
    await toast("Deleted Paper").waitFor();
    expect(saved().columns.map((c) => c.name)).not.toContain("Paper");
    await undo().click();
    await panel.getByRole("button", { name: "Delete the column Paper" }).waitFor();
    await panel.getByRole("button", { name: "Done" }).click();

    await panel.getByRole("radio", { name: "Chart" }).click();
    await panel.getByText("Minutes over time").waitFor();
    await panel.getByText("Jan 1, 2027 · Face from below").waitFor();
    await panel.getByRole("slider", { name: "Day" }).press("ArrowLeft");
    await panel.getByText("Dec 31, 2026 · Hand with a cup").waitFor();
    await shot("tables-7-line");
    await panel.getByRole("combobox", { name: "By" }).click();
    await tab.getByRole("option", { name: "Kind" }).click();
    await panel.getByText("Minutes, average by Kind").waitFor();
    await panel.getByText("40 min").waitFor();
    // A bar is as long as its number: 40, 35 and 17.5 minutes.
    const [hands, faces, boxes] = await panel
      .locator("figure li span[aria-hidden]")
      .evaluateAll((bars) => bars.map((b) => b.getBoundingClientRect().width));
    expect(faces! / hands!).toBeCloseTo(35 / 40, 1);
    expect(boxes! / hands!).toBeCloseTo(17.5 / 40, 1);
    await shot("tables-6-bars");
    expect(await tooWide(tab)).toEqual([]);

    // Leaving it takes the mark away.
    await panel.getByRole("button", { name: "All tables" }).click();
    await until(() => !saved().rows.some((r) => r.fresh));
    await shot("tables-8-all");
    await panel.getByRole("button", { name: /Drawing log/ }).click();
    await panel.getByRole("button", { name: "Columns" }).click();
    await panel.getByRole("button", { name: "Delete this table" }).click();
    await tab.waitForTimeout(400);
    await panel.getByRole("button", { name: "Delete it?" }).click();
    await panel.getByText("Recently deleted").waitFor();
    await panel.getByRole("button", { name: "Restore Drawing log" }).click();
    await panel.getByRole("button", { name: /Drawing log/ }).waitFor();
    await tab.keyboard.press("Escape");

    // The agent's row goes, and what the user did stays.
    await card.last().getByRole("button", { name: "Undo" }).click();
    await card.last().getByText("taken back").waitFor();
    expect(cell("Face from below", "Minutes")).toBeUndefined();
    expect(cell("Open hand", "Minutes")).toBe(50);
    await tab.reload();
    await card.last().getByText("taken back").waitFor();
    expect(errors).toEqual([]);
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "claims are held against their pages, and a team tells one result (%i wide)",
  async (width, height) => {
    const server = start(`claims-${width}`, 300);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await ask(tab, "Is it true that the middle finger is the longest? Keep a note");
    const card = tab.getByRole("region", { name: "Checked claims" });
    await card.getByText("1 of 4 found").waitFor();
    await tab.getByText("The rest is not that sure.").waitFor();
    await card.getByText("It does not say always.").waitFor();
    await card.getByText("Could not be checked").waitFor();
    expect(await card.getByText("The middle one is the longest.").count()).toBe(0);
    await card.scrollIntoViewIfNeeded();
    await shot("claims-1-card");
    await card.getByRole("button", { name: "Show the proof for 1" }).click();
    await card.getByText("The middle one is the longest.").waitFor();
    expect(
      await card.getByRole("link", { name: "example.com/box-hands" }).last().getAttribute("href"),
    ).toBe("https://example.com/box-hands#:~:text=The%20middle%20one%20is%20the%20longest.");
    await shot("claims-2-proof");
    await card.getByRole("button", { name: "Hide the proof" }).click();
    expect(await tooWide(tab)).toEqual([]);

    await tab
      .getByRole("button", { name: /What is true about hands/ })
      .first()
      .click();
    await tab.getByRole("button", { name: "Open note" }).click();
    const note = tab.getByRole("dialog");
    await note.getByText("1 of 2 found").waitFor();
    await shot("claims-3-note");
    while (await note.count()) {
      await tab.keyboard.press("Escape");
      await tab.waitForTimeout(400);
    }

    await ask(tab, "Look widely into palms and thumbs");
    const dock = tab.getByRole("region", { name: "Workers" });
    await dock.getByRole("button", { name: /^palms: Running/ }).waitFor();
    await dock.getByRole("button", { name: /^thumbs: Running/ }).waitFor();
    await tab.getByText("I would do the same.").waitFor({ timeout: 15_000 });
    await tab.getByRole("button", { name: "Done: palms" }).waitFor();
    await tab.getByRole("button", { name: "Done: thumbs" }).waitFor();
    // Both parts tell one result, with the checks of both.
    expect(await tab.getByText("I would do the same.").count()).toBe(1);
    await card.last().getByText("1 of 3 found").waitFor();
    await shot("claims-4-team");
    await tab.reload();
    await card.last().getByText("1 of 3 found").waitFor();
    expect(errors).toEqual([]);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "research goes to workers while the user keeps talking (%i wide)",
  async (width, height) => {
    const server = start(`workers-${width}`, 1200);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await ask(tab, "Look into hands and broken faces and feet");
    const dock = tab.getByRole("region", { name: "Workers" });
    await dock.getByRole("button", { name: /^hands: Running/ }).waitFor();
    await dock.getByRole("button", { name: "Cancel: feet" }).waitFor();
    await tab.getByText("Keep going meanwhile.").waitFor();
    await shot("workers-1-running");
    // The worker in line is not wanted anymore, and the chat goes on.
    await dock.getByRole("button", { name: "Cancel: feet" }).click();
    await dock.getByRole("button", { name: /^feet: Stopped/ }).waitFor();
    await dock.getByRole("button", { name: /^hands: Running/ }).click();
    await tab.getByText("Searching the web: Find out about hands.").last().waitFor();
    await shot("workers-2-open");
    await tab.keyboard.press("Escape");
    await ask(tab, "How will you teach me?");
    await tab.getByText("By rules for drawing.").waitFor();
    // A reload in the middle loses nothing.
    await tab.reload();

    await tab.getByRole("button", { name: "Done: hands" }).waitFor({ timeout: 15_000 });
    await tab.getByText("I would do the same.").waitFor();
    await tab.getByRole("button", { name: "Library, 1" }).waitFor();
    await shot("workers-3-told");
    await tab.getByRole("button", { name: "Done: hands" }).click();
    await tab.getByText("Most teachers start with one flat box for the palm.").waitFor();
    await tab.getByRole("heading", { name: "What the agent asked for" }).waitFor();
    await tab.keyboard.press("Escape");

    const broken = dock.getByRole("button", { name: /^broken faces: Failed/ });
    await broken.click();
    await tab.getByText("Your Claude plan's limit is reached.").last().waitFor();
    await shot("workers-4-failed");
    await tab.getByRole("button", { name: "Dismiss", exact: true }).click();
    await broken.waitFor({ state: "detached" });

    await tool(tab, "Workers");
    const panel = tab.getByRole("dialog", { name: "Workers" });
    await panel.getByRole("combobox", { name: "Worker model" }).click();
    await tab.getByRole("option", { name: /^Opus/ }).click();
    await panel.getByRole("combobox", { name: "Worker effort" }).waitFor();
    await shot("workers-5-panel");
    await panel.getByRole("combobox", { name: "Workers at once" }).click();
    await tab.getByRole("option", { name: "Off" }).click();
    await panel.getByText("The agent does everything in the chat").waitFor();
    await tab.reload();
    await ask(tab, "Look into eyes");
    await tab.getByText("because workers are off").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    void server.stop(true);
  },
  60_000,
);

test.concurrent.each([320, 360])(
  "a narrow phone never moves sideways, with everything in the bars (%i wide)",
  async (width) => {
    const server = start(`narrow-${width}`, 60, true);
    const { tab, errors, shot } = await open(server.url, width, 740);
    await create(tab, "Drawing manga characters from my own stories");
    const skip = tab.getByRole("button", { name: "Skip", exact: true });
    await skip.click();
    await tab.getByRole("heading", { name: "What can you do today?" }).waitFor();
    await skip.click();
    await tab.getByRole("button", { name: "Use this plan" }).click();
    await tab.getByRole("button", { name: "Plans, 0%" }).waitFor();
    await tab.getByRole("combobox", { name: "Model" }).click();
    await tab.getByRole("option", { name: /^Opus/ }).click();
    await tab.getByRole("combobox", { name: "Effort" }).click();
    await tab.getByRole("option", { name: "Extra high effort" }).click();
    await ask(tab, `Look at https://example.com/${"a-very-long-address-".repeat(8)}`);
    await tab.getByText(/Opus 5\.6, xhigh effort/).waitFor();
    await shot("narrow-1-chat");
    // Every control is still inside the screen.
    for (const name of ["More", "Add", "Attach files", "Send message"]) {
      const box = (await tab.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await tab.getByRole("button", { name: "More", exact: true }).click();
    await tab.getByRole("menuitem", { name: "Delete space" }).waitFor();
    await shot("narrow-2-menu");
    await tab.getByRole("menuitem", { name: /^Purpose/ }).click();
    await tab.getByRole("menuitemradio", { name: /^Research/ }).waitFor();
    await shot("narrow-3-purpose");
    await tab.keyboard.press("Escape");
    await tab.keyboard.press("Escape");
    await fromMenu(tab, "Delete space");
    await tab.getByRole("alertdialog").waitFor();
    await shot("narrow-4-delete");
    await tab.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(errors).toEqual([]);
    await tab.close();
    void server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "all spaces show what they hold, and folders can hold folders (%i wide)",
  async (width, height) => {
    const server = start(`overview-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    const openAll = () =>
      width > 640
        ? tab.getByRole("button", { name: "All spaces" }).click()
        : fromMenu(tab, "All spaces");
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I can't draw hands");
    await tab.getByRole("button", { name: "Library, 2" }).click();
    await tab.getByRole("button", { name: /^Hands\s*2$/ }).click();
    await tab.getByRole("button", { name: /^Hands built from boxes/ }).click();
    await tab.getByRole("combobox", { name: "Folder" }).fill("hands/Boxes");
    await tab.getByRole("option", { name: /Create/ }).click();
    await shot("all-1-move");
    // The open folder now shows the inner one, and going back leads up one level at a time.
    await tab.getByRole("button", { name: /^Boxes\s*1$/ }).click();
    await tab.getByRole("heading", { name: "Hands / Boxes" }).waitFor();
    await tab.getByRole("button", { name: /^Hands built from boxes/ }).waitFor();
    await tab.getByRole("button", { name: "Back to Hands" }).getByText("Hands / Boxes").click();
    await tab.getByRole("button", { name: /^漫画の手の描き方/ }).waitFor();
    await shot("all-2-inner");
    await tab.getByRole("button", { name: "All folders" }).click();
    await tab.getByRole("button", { name: /^Hands\s*2$/ }).waitFor();
    // A label and a search also find what is in an inner folder, and say where it is.
    const found = tab.getByRole("button", { name: /^Hands built from boxes/ });
    await tab.getByRole("button", { name: /^Beginner/ }).click();
    await found.waitFor();
    await tab.getByRole("dialog").getByText("Hands / Boxes").waitFor();
    await shot("all-2-label");
    await tab.getByRole("button", { name: /^Beginner/ }).click();
    await found.waitFor({ state: "detached" });
    await tab.getByLabel("Search the library").fill("Hands Boxes");
    await found.waitFor();
    await tab.getByRole("dialog").getByText("Hands / Boxes").waitFor();
    // The first Escape empties the search, and the second closes the library.
    await tab.keyboard.press("Escape");
    await found.waitFor({ state: "detached" });
    await tab.keyboard.press("Escape");

    await openAll();
    await tab.getByText("1 space, 2 sources").waitFor();
    await tab.getByRole("button", { name: "New space" }).click();
    await tab.getByRole("button", { name: "Cancel" }).click();
    await tab.getByText("1 space, 2 sources").waitFor();
    await tab.getByRole("button", { name: "New space" }).click();
    await create(tab, "The bones and muscles of the whole human body", "Research");
    await tab.getByRole("heading", { name: "What do you want to find out?" }).waitFor();

    await openAll();
    await tab.getByText("2 spaces, 2 sources").waitFor();
    await tab.getByText("Not used yet").waitFor();
    await shot("all-3-spaces");
    await tab.getByLabel("Search every library").fill("thumb starts low");
    await tab.getByRole("button", { name: /^Hands built from boxes/ }).click();
    await tab.getByRole("button", { name: "Read transcript" }).waitFor();
    expect(await tab.getByRole("button", { name: "Add to this library" }).count()).toBe(0);
    await tab.getByRole("button", { name: "Read transcript" }).click();
    await tab.getByRole("dialog").getByText("The thumb starts low").waitFor();
    await tab.keyboard.press("Escape");
    await shot("all-4-search");
    await tab.getByLabel("Search every library").fill("zebra");
    await tab.getByText("Nothing saved about “zebra”").waitFor();
    await tab.getByLabel("Search every library").fill("");

    // The button opens that space with its library, once.
    await tab.getByRole("button", { name: "Library of Drawing, 2" }).click();
    await tab.getByRole("dialog", { name: "Library" }).waitFor();
    await tab.keyboard.press("Escape");
    await tab.getByRole("dialog", { name: "Library" }).waitFor({ state: "detached" });
    await openAll();
    // The name beside the arrow leads back too.
    await tab.getByRole("button", { name: "Back" }).getByText("All spaces").click();
    await tab.getByRole("button", { name: "Library, 2" }).waitFor();
    expect(await tab.getByRole("dialog").count()).toBe(0);
    await openAll();
    await tab.getByRole("button", { name: /^The bones/ }).click();
    await tab.getByRole("button", { name: "Library, 0" }).waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    void server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "pictures can be swiped through and opened large wherever they are (%i wide)",
  async (width, height) => {
    const server = start(`pictures-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    const large = tab.getByRole("button", { name: "Zoom in" });
    const isLarge = async () => {
      await large.waitFor();
      // The picture first flies to the middle, and takes no keys until it is there.
      await tab.waitForTimeout(600);
    };
    const close = async () => {
      await tab.keyboard.press("Escape");
      await large.waitFor({ state: "detached" });
    };
    const inView = (name: string) =>
      tab.waitForFunction(
        (label) =>
          [...document.querySelectorAll(`[aria-label="${label}"]`)].some((el) => {
            const at = el.getBoundingClientRect();
            const box = el.closest("section")!.getBoundingClientRect();
            return at.width > 0 && Math.abs(at.left - box.left) < 2;
          }),
        name,
      );
    await create(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I can't draw hands");
    await tab.getByRole("button", { name: "Library, 2" }).waitFor();

    // In a source: the cover first, then every picture inside.
    await tab.getByRole("button", { name: /^漫画の手の描き方/ }).click();
    const carousel = tab.getByRole("region", { name: "Pictures of 漫画の手の描き方" });
    await inView("View 漫画の手の描き方");
    await shot("pic-1-source");
    await carousel.getByRole("group", { name: /slides$/ }).focus();
    await tab.keyboard.press("ArrowRight");
    await inView("View 手のひら");
    await tab.waitForTimeout(700);
    // Every picture is as wide as the box, and the one asked for is the one in it.
    const [box, picture] = await Promise.all([
      carousel.boundingBox(),
      carousel.getByRole("button", { name: "View 手のひら" }).boundingBox(),
    ]);
    expect(Math.abs(picture!.width - box!.width)).toBeLessThan(2);
    expect(Math.abs(picture!.x - box!.x)).toBeLessThan(2);
    await shot("pic-2-next");
    await carousel.getByRole("button", { name: "View 手のひら" }).click();
    await isLarge();
    // Going on in the large view takes the carousel along.
    await tab.keyboard.press("ArrowRight");
    await tab.getByText("Photo 3 of 3: 指").waitFor({ state: "attached" });
    // Fast presses all count.
    for (const key of ["ArrowLeft", "ArrowLeft", "ArrowRight", "ArrowRight"])
      await tab.keyboard.press(key);
    await tab.waitForTimeout(900);
    await tab.getByText("Photo 3 of 3: 指").waitFor({ state: "attached" });
    await shot("pic-3-large");
    await close();
    await inView("View 指");

    // In the saved page, a tap on a picture in the text.
    await tab.getByRole("button", { name: "Read saved copy" }).click();
    const copy = tab.getByRole("dialog", { name: "漫画の手の描き方" });
    await copy.getByRole("img", { name: "指" }).last().click();
    await tab.getByText(/^Photo 2 of 2/).waitFor({ state: "attached" });
    await close();
    await shot("pic-4-copy");
    await tab.keyboard.press("Escape");
    await copy.waitFor({ state: "detached" });

    // In the steps of an answer, with the way to the source.
    await ask(tab, "Show me the steps from my source");
    await tab.getByRole("button", { name: "View Copy picture 1" }).click();
    await isLarge();
    await tab.keyboard.press("ArrowRight");
    await tab.getByText(/^Photo 2 of 2/).waitFor({ state: "attached" });
    await close();
    await shot("pic-5-steps");
    await tab.getByRole("button", { name: "Open the source" }).first().click();
    await copy.waitFor();
    await tab.keyboard.press("Escape");
    expect(errors).toEqual([]);
    await tab.close();
    void server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [360, 780],
])(
  "Gemini goes on when Claude's plan is used up, and Claude comes back (%i wide)",
  async (width, height) => {
    const server = start(`gemini-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    const model = tab.getByRole("combobox", { name: "Model" });
    await model.getByText("Sonnet").first().waitFor();

    // Each provider has a tab, and the search looks through both.
    await model.click();
    const picker = tab.getByRole("dialog", { name: "Pick a model" });
    await picker.getByRole("option", { name: /Haiku/ }).waitFor();
    expect(await picker.getByRole("option", { name: /Gemini/ }).count()).toBe(0);
    await shot("gemini-1-claude-tab");
    await picker.getByRole("radio", { name: "Gemini" }).click();
    await picker.getByRole("option", { name: /Gemini 4 Neon/ }).waitFor();
    expect(await picker.getByRole("option", { name: /Haiku/ }).count()).toBe(0);
    await shot("gemini-2-gemini-tab");
    const search = picker.getByRole("combobox", { name: "Search by name" });
    await search.fill("haiku");
    await picker.getByRole("option", { name: /Haiku/ }).waitFor();
    expect(await picker.getByRole("option").count()).toBe(1);
    await search.fill("nothing like this");
    await picker.getByText("No model with that name.").waitFor();
    await search.fill("flash");
    await picker.getByRole("option", { name: /Flash/ }).waitFor();
    await search.press("Enter");
    await picker.waitFor({ state: "detached" });
    await model.getByText("Gemini 3.8 Flash").first().waitFor();
    // The limits shown are those of whoever answers.
    const geminiUsage = tab.getByRole("button", { name: "Gemini usage, 5 hours 12%, Week 64%" });
    await geminiUsage.waitFor();

    // A model picked by hand stays, also after a reload.
    await tab.reload();
    await geminiUsage.click();
    const plans = tab.getByRole("dialog", { name: "Usage" }).getByRole("heading", { level: 3 });
    await plans.filter({ hasText: "Used from your Gemini plan" }).waitFor();
    expect((await plans.allTextContents()).slice(0, 2)).toEqual([
      "Used from your Gemini plan",
      "Used from your Claude plan",
    ]);
    await shot("gemini-7-usage");
    await tab.keyboard.press("Escape");
    await model.getByText("Gemini 3.8 Flash").first().waitFor();
    await ask(tab, "How long is a thumb?");
    await tab.getByText("Gemini here. Hello.").waitFor();
    await tab.getByText("Answered by Gemini").waitFor();
    await shot("gemini-3-answer");

    await model.click();
    await picker.getByRole("radio", { name: "Claude" }).click();
    await picker.getByRole("option", { name: /Sonnet/ }).click();
    await model.getByText("Sonnet").first().waitFor();
    await tab.getByRole("button", { name: /^Usage, 5 hours/ }).waitFor();
    await ask(tab, "The plan is used up for a moment");
    await tab.getByRole("button", { name: "Continue with Gemini" }).waitFor();
    await shot("gemini-4-limit");
    await tab.getByRole("button", { name: "Continue with Gemini" }).click();
    await tab.getByText(/Gemini answers until/).waitFor();
    await tab.getByText('Before this you asked "How long is a thumb?".').waitFor();
    await model.getByText("Gemini").first().waitFor();
    await shot("gemini-5-goes-on");
    // Claude is back by itself once its limit has reset.
    await model.getByText("Sonnet").first().waitFor({ timeout: 15_000 });

    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [360, 780],
])(
  "signing in to Google happens inside the app, and survives a wrong code (%i wide)",
  async (width, height) => {
    const server = start(`google-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    const panel = tab.getByRole("dialog", { name: "Usage" });
    await tab.getByRole("button", { name: /^Usage/ }).click();
    await panel.getByRole("button", { name: "Sign out of Google" }).click();
    await panel.getByRole("button", { name: /confirm|sure|again|Sign out/i }).click();
    await panel.getByText("Gemini is not signed in to Google.").waitFor();
    await tab.keyboard.press("Escape");

    // Claude is used up, so this is when the user finds out.
    await ask(tab, "The plan is used up");
    await tab.getByText(/^Your Claude plan's limit is reached\. Claude is back/).waitFor();
    await tab.getByRole("button", { name: "Continue with Gemini" }).click();
    const setUp = tab.getByRole("dialog", { name: "Set up Gemini" });
    const code = setUp.getByRole("textbox", { name: "Code from Google" });
    await setUp.getByRole("button", { name: "Open Google" }).and(tab.locator(":enabled")).waitFor();
    await shot("google-1-sign-in");
    // A phone may drop this page while the user is at Google.
    await tab.reload();
    await code.fill("wrong");
    await setUp.getByRole("button", { name: "Finish" }).click();
    await setUp.getByText(/did not accept that code/).waitFor();
    await shot("google-2-wrong-code");
    await code.fill("4/right");
    await code.press("Enter");
    await tab.getByText("Gemini is ready").first().waitFor();
    await setUp.waitFor({ state: "detached" });
    await tab.getByRole("button", { name: "Continue with Gemini" }).click();
    await tab.getByText("Answered by Gemini").waitFor();

    // Both plans are used up, so nobody can take over.
    await tab.route("**/api/gemini/limits", (route) =>
      route.fulfill({
        json: [{ label: "5 hours", usedPercent: 100, resetsAt: "2099-01-01T00:00:00Z" }],
      }),
    );
    await tab.reload();
    const model = tab.getByRole("combobox", { name: "Model" });
    await model.click();
    const picker = tab.getByRole("dialog", { name: "Pick a model" });
    await picker.getByRole("radio", { name: "Claude" }).click();
    await picker.getByRole("option", { name: /Sonnet/ }).click();
    await ask(tab, "The plan is used up");
    await tab.getByText(/Gemini is used up too, until/).waitFor();
    expect(await tab.getByRole("button", { name: /^Continue with/ }).count()).toBe(0);
    await shot("google-3-both-full");
    expect(errors.filter((e) => !e.includes("409"))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "each space keeps its own model, and a new one starts on Sonnet with medium effort",
  async () => {
    const server = start("space-models");
    const { tab, errors } = await open(server.url, 390, 844);
    const model = tab.getByRole("combobox", { name: "Model" });
    const effort = tab.getByRole("combobox", { name: "Effort" });
    const shows = async (name: string, level: string) => {
      await model.getByText(name).first().waitFor();
      await effort.getByText(level).first().waitFor();
    };
    const go = async (name: string) => {
      await tab.getByRole("combobox", { name: "Space" }).click();
      await tab.getByRole("option", { name }).click();
    };
    const add = async (name: string) => {
      await tab.getByRole("combobox", { name: "Space" }).click();
      await tab.getByLabel("Find a space").fill(name);
      await tab.keyboard.press("Enter");
      await create(tab, name);
      await tab.getByRole("combobox", { name: "Space" }).getByText(name).first().waitFor();
    };
    await create(tab, "Drawing");
    await shows("Sonnet", "Medium");

    // The one pick for all spaces, from before each had its own, stays with the spaces of then.
    await tab.evaluate(() =>
      localStorage.setItem("co-bench:model", JSON.stringify({ model: "opus", effort: "low" })),
    );
    await tab.reload();
    await shows("Opus", "Low");
    await add("Japanese");
    await shows("Sonnet", "Medium");

    await effort.click();
    await tab.getByRole("option", { name: "High effort", exact: true }).click();
    await go("Drawing");
    await shows("Opus", "Low");
    await tab.reload();
    await shows("Opus", "Low");
    await go("Japanese");
    await shows("Sonnet", "High");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent(
  "Gemini starts workers on its own plan, and Claude goes on when Gemini is used up",
  async () => {
    const server = start("gemini-workers", 700);
    const { tab, errors, shot } = await open(server.url, 390, 844);
    await create(tab, "Drawing");
    const model = tab.getByRole("combobox", { name: "Model" });
    await model.click();
    const picker = tab.getByRole("dialog", { name: "Pick a model" });
    await picker.getByRole("radio", { name: "Gemini" }).click();
    await picker.getByRole("option", { name: /Gemini 4 Neon/ }).click();
    await ask(tab, "Look into hands");
    const dock = tab.getByRole("region", { name: "Workers" });
    await dock.getByRole("button", { name: /^hands: Running/ }).click();
    await tab
      .getByText(/^Gemini 4 Neon/)
      .last()
      .waitFor();
    await shot("gemini-8-worker");
    await tab.keyboard.press("Escape");
    await tab.getByRole("button", { name: "Done: hands" }).waitFor({ timeout: 15_000 });

    await ask(tab, "everything is used up");
    await tab.getByText(/limit for Gemini is reached\. Gemini is back/).waitFor();
    await shot("gemini-9-used-up");
    await tab.getByRole("button", { name: "Continue with Claude" }).click();
    await tab.getByText(/Claude answers until/).waitFor();
    await model.getByText("Sonnet").first().waitFor();
    await tab.getByRole("button", { name: /^Usage, 5 hours/ }).waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

const withJobs = async (name: string, width: number, height: number) => {
  const server = start(name);
  const opened = await open(server.url, width, height);
  const { tab } = opened;
  await create(tab, "Work");
  await ask(tab, "Find jobs that fit me, and look again every Monday morning.");
  await tab.getByRole("button", { name: "See the jobs" }).click();
  const jobs = tab.getByRole("dialog", { name: "Jobs" });
  await jobs.getByText("Every Monday at 07:00").waitFor();
  await jobs.getByRole("button", { name: "Run now" }).click();
  await jobs.getByText("Runs now").waitFor();
  expect(await jobs.getByRole("button", { name: "Run now" }).isDisabled()).toBeTrue();
  await jobs.getByRole("region", { name: "Recommended" }).getByText("Hoshi Pay").waitFor();
  return { ...opened, server, jobs };
};

test("jobs come by themselves, with the best ones, the gaps and the pay on top", async () => {
  const { tab, shot, errors, server, jobs } = await withJobs("jobs", 1280, 900);
  const best = jobs.getByRole("region", { name: "Recommended" });
  expect(await best.getByRole("button").count()).toBe(3);
  // The one Co-Bench could not find on its page comes last, and says so.
  expect(await best.getByRole("button").last().textContent()).toContain("Not checked");
  await jobs.getByRole("region", { name: "Pay" }).getByText("from 4 ads").waitFor();
  await jobs.getByText("These are too few ads to rely on.").waitFor();
  // No course gives ten years of work.
  expect(await jobs.getByRole("button", { name: "Learn Years of work" }).count()).toBe(0);
  await shot("jobs");
  const table = jobs.getByRole("table");
  expect(await table.getByRole("row").count()).toBe(1 + 5);

  await jobs.getByRole("button", { name: "Jobs that ask for AWS" }).click();
  expect(await table.getByRole("row").count()).toBe(1 + 3);
  await tab.waitForTimeout(500);
  await shot("jobs-table");
  await jobs.getByRole("button", { name: /Show all again/ }).click();

  await table.getByRole("button", { name: /Go developer/ }).click();
  const one = tab.getByRole("dialog", { name: "Go developer" });
  await one.getByText("1+ year of Go, or 3+ of another typed language").waitFor();
  await one.getByText("You have: Python, about 3 years").waitFor();
  await one.getByRole("button", { name: "Not for me" }).click();
  await one.getByRole("textbox", { name: "Why not?" }).fill("Too little pay");
  await one.getByRole("button", { name: "Save" }).click();
  await one.getByRole("button", { name: "Saved" }).waitFor();
  await shot("job");
  await one.getByRole("button", { name: "Close" }).click();
  await jobs.getByRole("button", { name: /^Not for me/ }).click();
  await table.getByRole("button", { name: /Go developer/ }).waitFor();

  // The user's decision is still there after a new run and a reload.
  await jobs.getByRole("button", { name: "Run now" }).click();
  await jobs.getByText("Runs now").waitFor();
  await jobs.getByText("Next: ").waitFor();
  await tab.reload();
  await tab.getByRole("button", { name: "Jobs, 4" }).click();
  await jobs.getByRole("button", { name: /^Not for me/ }).click();
  await table.getByRole("button", { name: /Go developer/ }).click();
  expect(await one.getByRole("textbox", { name: "Why not?" }).inputValue()).toBe("Too little pay");
  await one.getByRole("button", { name: "Ask about this" }).click();
  await tab.getByText("Go developer, Sora Games").waitFor();
  await ask(tab, "Is it worth it?");
  await tab.getByText("You asked about 1").waitFor();

  await tab.getByRole("button", { name: "Jobs, 4" }).click();
  await jobs.getByRole("button", { name: "Learn AWS" }).click();
  await tab.waitForFunction(() =>
    document.querySelector("textarea")?.value.startsWith("Make me a roadmap to learn AWS"),
  );
  expect(errors).toEqual([]);
  await server.stop(true);
}, 60_000);

test("a phone can change, pause and delete what repeats", async () => {
  const { tab, shot, errors, server, jobs } = await withJobs("jobs-phone", 360, 740);
  await jobs.getByText("Next: ").waitFor();
  await shot("jobs-phone");
  expect(await jobs.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTrue();
  await jobs.getByRole("region", { name: "Your gaps" }).evaluate((el) => el.scrollIntoView());
  await shot("jobs-phone-gaps");
  await jobs.getByRole("region", { name: "All jobs" }).evaluate((el) => el.scrollIntoView());
  await shot("jobs-phone-list");
  const more = (item: string) =>
    jobs
      .getByRole("button", { name: "More for Backend jobs in Japan" })
      .click()
      .then(() => tab.getByRole("menuitem", { name: item }).click());
  await more("Change");
  await jobs.getByRole("button", { name: "Thu" }).click();
  await jobs.getByLabel("Time").fill("21:30");
  await shot("jobs-phone-change");
  await jobs.getByRole("button", { name: "Save" }).click();
  await jobs.getByText("Every Mon, Thu at 21:30").waitFor();
  await more("Pause");
  await jobs.getByText("Paused").waitFor();
  await jobs
    .getByRole("button", { name: /Backend developer/ })
    .first()
    .click();
  const one = tab.getByRole("dialog", { name: "Backend developer" });
  await one.getByRole("button", { name: "Applied" }).click();
  await one.getByRole("button", { name: "Applied", pressed: true }).waitFor();
  await shot("job-phone");
  await one.getByRole("button", { name: "Close" }).click();
  await more("Turn on again");
  await more("Delete");
  await jobs.getByRole("button", { name: "Look again every week" }).waitFor();
  // What was found stays.
  await jobs.getByRole("button", { name: /^Applied/ }).waitFor();
  expect(errors).toEqual([]);
  await server.stop(true);
}, 60_000);

test.each([320, 360])(
  "nothing an answer can show is wider than a phone (%i wide)",
  async (width) => {
    const word = "Supercalifragilisticexpialidocious";
    const link = `https://example.com/${"never-ends-".repeat(12)}`;
    const server = start(`long-${width}`, 60, false, null, {
      connected: async () => true,
      read: async () => ({ text: null, missing: link, later: "failed" }),
    });
    const store = new Store(join(dir, `long-${width}`));
    const { id } = store.createSpace("Work", "learn");
    const text = `${word.repeat(3)} ${link} \`${link}\`\n\n\`\`\`sh\n${link}\n\`\`\`\n\n| a | b |\n|-|-|\n| ${link} | b |`;
    const wideDrawing =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 200"><path d="M0 0h900v200z"/></svg>';
    const cards: Card[] = [
      {
        kind: "steps",
        title: `${word} ${word.slice(0, 20)}`,
        purpose: { trains: link, usedFor: word.repeat(3) },
        steps: [
          { title: word + word.slice(0, 20), text },
          { title: "Next", text },
        ],
      },
      {
        kind: "map",
        title: word,
        parts: ["a", "b", "c"].map((part) => ({
          id: part,
          name: word.slice(0, 18),
          hint: word.slice(0, 20),
          about: link,
          here: part === "a",
        })),
        links: [
          { from: "a", to: "b" },
          { from: "a", to: "c" },
        ],
      },
      {
        kind: "comparison",
        title: word,
        options: ["One", "Two", word.slice(0, 30)],
        pick: "One",
        points: [
          { name: word.slice(0, 30), values: [link.slice(0, 90), "x", word] },
          { name: "b", values: ["1", "2", "3"] },
        ],
        note: link,
      },
      {
        kind: "review",
        title: word.repeat(2),
        result: "partly there",
        mine: { result: "good enough", why: link },
        good: [{ what: link, where: word }],
        missing: [{ what: word.repeat(4), where: link }],
        next: link,
      },
      {
        kind: "claims",
        title: "Checked claims",
        claims: (["yes", "partly", "no", "unread"] as const).map((found, i) => ({
          n: i + 1,
          text: link,
          url: i ? link : null,
          sourceId: null,
          page: word.repeat(4),
          found,
          words: link,
          why: link,
        })),
      },
      {
        kind: "questions",
        questions: [
          {
            text: word.repeat(3),
            several: false,
            photo: true,
            options: [
              { name: word, hint: link, drawing: wideDrawing },
              { name: "B", hint: "", drawing: wideDrawing },
              { name: word.slice(0, 30), hint: "" },
            ],
          },
        ],
      },
    ];
    const long = {
      skill: word + word.slice(0, 20),
      task: link,
      text: word,
      hint: link,
      solution: link,
    };
    const exercises: ItemInput["answer"][] = [
      {
        by: "write",
        fields: [word],
        mustUse: [{ name: word.repeat(1), forms: ["x"] }],
      },
      { by: "fix", parts: [word.repeat(2), link.slice(0, 80)], wrong: 1 },
      { by: "pick", options: [word.repeat(2), link.slice(0, 110)], right: word.repeat(2) },
      { by: "talk", who: word, lines: [link] },
      { by: "draw", character: "右" },
      { by: "draw" },
    ];
    const outcome = {
      reply: { by: "skip" as const },
      verdict: "not yet" as const,
      why: [link, word.repeat(3)],
      better: link,
      source: link,
      back: { on: "2030-01-01", understood: false },
    };
    const table = store.addTable(id, {
      name: word.repeat(1) + word.slice(0, 20),
      columns: (["text", "number", "choice", "day", "link", "tick"] as const).map((kind) => ({
        id: kind,
        name: word + kind,
        kind,
        unit: kind === "number" ? "hours" : "",
        choices: kind === "choice" ? [word, "B"] : [],
        mine: kind === "tick",
      })),
      rows: [1, 2].map((n) => ({
        id: `${n}`,
        cells: {
          text: link,
          number: 1234567.89 * n,
          choice: word,
          day: `2027-01-0${n}`,
          link,
          tick: true,
        },
        fresh: true,
      })),
    });
    for (const chart of [null, "choice", "day"])
      cards.push({
        kind: "table",
        tableId: table.id,
        title: table.name,
        done: ["12 rows added", "1 column changed"],
        changes: [store.editTable(id, table.id, [], true)],
        chart: chart ? { number: "number", by: chart } : null,
      });
    const longPlan = store.addPlan(id, {
      goal: word.repeat(2),
      learning: true,
      draft: { old: null },
      stages: ["one", "two"].map((stage) => ({
        id: stage,
        name: word,
        result: link,
        choice: link,
        tasks: [
          {
            id: stage,
            title: word.repeat(4),
            how: link,
            purpose: { trains: link, usedFor: word.repeat(3) },
            minutes: 600,
            day: "2027-01-01",
            wait: link.slice(0, 80),
            done: false,
            updates: [{ id: "u", day: "2026-12-30", note: word.repeat(8) }],
          },
        ],
      })),
    });
    const gone = store.addPlan(id, { goal: word.repeat(2), learning: false, stages: [] });
    store.deletePlan(id, gone.id);
    store.addPlan(id, {
      goal: `${word} now`,
      learning: false,
      stages: [
        {
          id: "s",
          name: "",
          tasks: [
            {
              id: "late",
              title: word.repeat(4),
              day: "2026-12-31",
              wait: word.repeat(2),
              done: false,
            },
          ],
        },
      ],
    });
    for (const plan of [longPlan, gone])
      cards.push({ kind: "roadmap", title: plan.goal, planId: plan.id });
    for (const [i, answer] of exercises.entries())
      cards.push({
        kind: "exercises",
        title: word.repeat(2),
        items: [0, 1].map(() => ExercisesInput.items.element.parse({ ...long, answer })),
        outcomes: i % 2 ? [null, null] : [outcome, null],
      });
    const source = store.saveSource(id, {
      url: link,
      title: word.repeat(3),
      kind: "page",
      reason: link,
      labels: ["Japan", "Full stack", "No Japanese needed", word],
      folder: null,
      text,
      image: null,
    });
    store.saveSource(id, {
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: `Later ${word.repeat(3)}`,
      kind: "video",
      reason: link,
      labels: [word, "Japan"],
      folder: null,
      text: null,
      image: null,
      later: "away",
    });
    store.addWaiting(id, {
      question: "",
      attachments: await Promise.all(
        ["tone.mp3", "clip.mp4"].map(async (name) => {
          const file = Bun.file(new URL(`../test/fixtures/${name}`, import.meta.url));
          return readUpload(new File([await file.bytes()], `${word}${name}`));
        }),
      ),
      about: [],
      skill: null,
      choice: { model: null, effort: null },
    });
    const [sent] = store.queue(id).waiting;
    const { turn: heard } = store.startWaiting(id, sent!.id);
    store.finishTurn({ ...heard, status: "done", answer: "Heard." });
    for (const card of cards) {
      const turn = startTurn(store, id, `${word.repeat(2)} ${link}`);
      store.finishTurn({
        ...turn,
        status: card.kind === "map" ? "failed" : "done",
        error: card.kind === "map" ? link : null,
        answer: `## ${word.repeat(2)}\n\n${text}\n\n<details><summary>${word.repeat(3)}</summary>x</details>`,
        cards: [card],
        sources: [source],
      });
      if (card.kind === "steps" || card.kind === "map")
        store.keepCard(id, `${turn.id}:0`, {
          reason: link,
          labels: [word],
          folder: `${word}/${word}`,
        });
    }
    const kept = store.sources(id).filter((s) => s.id !== source.id);
    for (const [i, one] of kept.entries())
      store.link(
        id,
        {
          fromId: one.id,
          toId: source.id,
          kind: LINK_KINDS[i % LINK_KINDS.length]!,
          onFrom: link,
          onTo: word.repeat(3),
        },
        true,
      );
    const answered = store.turns(id).find((t) => t.cards[0]?.kind === "exercises")!;
    store.setOutcome(id, `${answered.id}:0`, 0, { ...outcome, back: null });
    store.saveJob(
      id,
      {
        url: link,
        title: word.repeat(2),
        company: word.repeat(2),
        place: word.repeat(2),
        remote: "hybrid",
        pay: { min: 6e6, max: 8e6, currency: "JPY", per: "year" },
        language: word,
        visa: null,
        skills: [word, word],
        fit: "strong",
        why: link,
        experience: link,
        gaps: [{ name: word, asks: link, has: word.repeat(3), required: true, learn: true }],
      },
      true,
    );
    store.saveSchedule(
      id,
      {
        title: word.repeat(2),
        brief: link,
        skill: "job-research",
        when: { every: "week", days: [1, 2, 4, 6], time: "07:00" },
        background: true,
        zone: "UTC",
        paused: true,
        nextAt: null,
      },
      { model: null, effort: null },
    );
    store.saveFact(id, { topic: word, text: link, everywhere: true });
    store.setRules(id, `${link}\n${word.repeat(3)}`);
    // A finger is not a mouse: some controls grow for it.
    const tab = await browser.newPage({
      viewport: { width, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    await tab.goto(server.url.href, { timeout: 30_000 });
    await tab.locator("[data-conversation]").waitFor();
    await tab.getByRole("button", { name: "Save" }).first().waitFor();
    await tab.getByRole("button", { name: "Show the proof for 1" }).click();
    // The browser only moves a chat sideways when something in it sticks out.
    expect(await tooWide(tab)).toEqual([]);
    if (shots) await tab.screenshot({ path: join(shots, `long-${width}.png`) });

    const panels: [string, () => Promise<unknown>][] = [
      // In the chat, a card that is open leaves a hidden copy behind.
      [
        "chat card",
        () =>
          tab
            .locator("[data-conversation]")
            .getByRole("button", { name: /Web page/ })
            .last()
            .click(),
      ],
      [
        "practice",
        async () => {
          await tab.getByRole("button", { name: "More", exact: true }).click();
          await tab.getByRole("menuitem", { name: /^Practice/ }).click();
        },
      ],
      ["library", () => tab.getByRole("button", { name: /^Library/ }).click()],
      [
        "source",
        () =>
          tab
            .getByRole("dialog")
            .getByRole("button", { name: /^Super/ })
            .last()
            .click(),
      ],
      [
        "waiting video",
        async () => {
          await tab.getByRole("button", { name: /^Library/ }).click();
          await tab.getByRole("button", { name: "Try now" }).click();
          await tab.getByText("a transcript failed").waitFor();
          expect(await tooWide(tab)).toEqual([]);
          await tab
            .getByRole("dialog")
            .getByRole("button", { name: /^Later/ })
            .last()
            .click();
          await tab.getByText("Its transcript is not here yet.").waitFor();
        },
      ],
      [
        "linked source",
        async () => {
          const linked = tab
            .getByRole("region", { name: "Goes with this" })
            .getByRole("button", { name: /^Super/ })
            .first();
          await linked.scrollIntoViewIfNeeded();
          // Far down in a tall source, the way out is still there.
          const close = await tab.getByRole("button", { name: "Close" }).last().boundingBox();
          expect(close!.y).toBeGreaterThan(0);
          await linked.click();
        },
      ],
      [
        "library at a saved card",
        () =>
          tab
            .getByRole("button", { name: /^Go to Super.* \/ / })
            .last()
            .click(),
      ],
      [
        "selecting",
        async () => {
          await tab.getByRole("button", { name: /^Library/ }).click();
          await tab.getByRole("button", { name: "Select several" }).click();
          await tab.getByRole("button", { name: /^Select all/ }).click();
          await tab.getByRole("toolbar").getByRole("combobox", { name: "Labels" }).click();
        },
      ],
      ["jobs", () => fromMenu(tab, "Jobs")],
      [
        "job",
        () =>
          tab
            .getByRole("dialog")
            .getByRole("button", { name: /Strong fit/ })
            .first()
            .click(),
      ],
      ["tables", () => fromMenu(tab, "Tables")],
      [
        "table",
        async () => {
          await fromMenu(tab, "Tables");
          await tab
            .getByRole("dialog")
            .getByRole("button", { name: /^Super/ })
            .click();
        },
      ],
      [
        "table row",
        () =>
          tab
            .getByRole("dialog")
            .getByRole("button", { name: /^https/ })
            .first()
            .click(),
      ],
      [
        "table columns",
        async () => {
          await fromMenu(tab, "Tables");
          await tab
            .getByRole("dialog")
            .getByRole("button", { name: /^Super/ })
            .click();
          await tab.getByRole("button", { name: "Columns" }).click();
          await tab
            .getByRole("button", { name: /^Change Super/ })
            .first()
            .click();
        },
      ],
      ["table chart", () => tab.getByRole("radio", { name: "Chart" }).click()],
      ["plans", () => fromMenu(tab, "Plans")],
      ["plan", () => tab.getByRole("dialog").getByRole("button", { name: /Draft/ }).click()],
      [
        "plan task",
        () => tab.getByRole("dialog").getByRole("button", { name: "Change", exact: true }).click(),
      ],
      [
        "feedback",
        async () => {
          await fromMenu(tab, "Feedback");
          await tab.getByRole("button", { name: "See the reasons" }).first().click();
        },
      ],
      ["about you", () => fromMenu(tab, "About you")],
      ["rules", () => fromMenu(tab, "Rules")],
      ["repeats", () => fromMenu(tab, "Repeats")],
      [
        "repeat form",
        async () => {
          await fromMenu(tab, "Repeats");
          await tab.getByRole("button", { name: /^More for Super/ }).click();
          await tab.getByRole("menuitem", { name: "Change" }).click();
        },
      ],
      ["workers", () => tool(tab, "Workers")],
      ["usage", () => tab.getByRole("button", { name: /^Usage/ }).click()],
      ["all spaces", () => fromMenu(tab, "All spaces")],
    ];
    const wide: Record<string, string[]> = {};
    for (const [name, show] of panels) {
      // These open on top of the one before.
      if (
        ![
          "source",
          "linked source",
          "job",
          "table row",
          "table chart",
          "plan",
          "plan task",
        ].includes(name)
      )
        while (await tab.getByRole("dialog").count()) {
          await tab.keyboard.press("Escape");
          await tab.waitForTimeout(400);
        }
      await show();
      await tab.waitForTimeout(500);
      const found = await tooWide(tab);
      if (found.length) wide[name] = found;
      if (shots) await tab.screenshot({ path: join(shots, `long-${name}-${width}.png`) });
    }
    expect(wide).toEqual({});
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 900],
  [360, 740],
])(
  "anything can run by itself, and its answer comes in the chat (%i wide)",
  async (width, height) => {
    const server = start(`repeats-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await fromMenu(tab, "Repeats");
    const panel = tab.getByRole("dialog", { name: "Repeats" });
    await panel.getByText("Nothing runs by itself yet").waitFor();
    await shot("repeats-1-empty");
    await panel.getByRole("button", { name: "A short practice every morning" }).click();
    await shot("repeats-2-form");
    await panel.getByRole("radio", { name: "Monthly" }).click();
    await panel.getByRole("combobox", { name: "Day of the month" }).click();
    await tab.getByRole("option", { name: "31" }).click();
    await panel.getByText("it runs on the last day").waitFor();
    await panel.getByRole("radio", { name: "Once" }).click();
    await panel.getByLabel("Date").fill("2020-01-02");
    await panel.getByRole("button", { name: "Save" }).click();
    await panel.getByText("That time has already passed.").waitFor();
    await shot("repeats-3-once");
    await panel.getByRole("radio", { name: "Weekly" }).click();
    await panel.getByRole("button", { name: "Save" }).click();
    await panel.getByText("Every day at 08:00, in the chat").waitFor();

    await panel.getByRole("button", { name: "New" }).click();
    await panel.getByLabel("What should it do?").fill("Compare my last two drawings");
    await panel.getByRole("switch").click();
    await panel.getByRole("button", { name: "Save" }).click();
    await panel.getByText("Every day at 08:00, in the background").waitFor();
    const row = panel.getByRole("listitem").filter({ hasText: "Compare my last two drawings" });
    await row.getByRole("button", { name: /^More for/ }).click();
    await tab.getByRole("menuitem", { name: "Delete" }).click();
    await row.waitFor({ state: "detached" });
    await tab.getByRole("button", { name: "Undo" }).click();
    await row.getByText("Next: ").waitFor();
    await shot("repeats-4-list");

    await panel.getByRole("button", { name: "Run now" }).first().click();
    await tab.keyboard.press("Escape");
    await tab.getByText("Your practice for today").waitFor();
    await shot("repeats-5-answer");
    // Its prompt is on the Repeats page, and not shown as something the user said.
    expect(await tab.getByText("Give me a 10 minute practice").count()).toBe(0);

    // What runs while the user is somewhere else is marked until they look.
    await fromMenu(tab, "All spaces");
    await tab.evaluate(async () => {
      const [space] = await (await fetch("/api/spaces")).json();
      const { schedules } = await (await fetch(`/api/spaces/${space.id}`)).json();
      const run = `/api/spaces/${space.id}/schedules/${schedules[0].id}/run`;
      await fetch(run, { method: "POST", headers: { "content-type": "application/json" } });
    });
    await tab.getByText("New: A short practice every morning").waitFor({ timeout: 15_000 });
    await shot("repeats-6-new");
    await tab.getByRole("button", { name: "Drawing", exact: true }).click();
    await tab.getByText("Your practice for today").first().waitFor();
    await tab.waitForTimeout(500);
    await fromMenu(tab, "All spaces");
    await tab.getByRole("button", { name: "Drawing", exact: true }).waitFor();
    expect(await tab.getByText(/^New: /).count()).toBe(0);
    expect(errors.filter((e) => !e.includes("400"))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [360, 740],
])(
  "the user's own rules come from the chat or the page (%i wide)",
  async (width, height) => {
    const server = start(`rules-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Work", "General");
    await ask(tab, "From now on show code in Python");
    await tab.getByRole("button", { name: "Rule kept" }).click();
    const panel = tab.getByRole("dialog", { name: "Rules" });
    const box = panel.getByRole("textbox", { name: "Your rules" });
    expect(await box.inputValue()).toBe("show code in Python");
    expect(await panel.getByRole("button", { name: "Save" }).isDisabled()).toBe(true);
    await box.fill("show code in Python\nend with one thing to try");
    await shot("rules");
    await panel.getByRole("button", { name: "Save" }).click();
    await tab.getByText("It counts from your next question.").waitFor();
    await tab.reload();
    await fromMenu(tab, "Rules");
    expect(await box.inputValue()).toBe("show code in Python\nend with one thing to try");

    await tab.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    await ask(tab, "Practice with me every morning");
    await tab.getByRole("button", { name: "See what repeats" }).click();
    await tab.getByRole("dialog", { name: "Repeats" }).getByText("Morning practice").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [360, 780],
])(
  "many sources get labels, move and go at once (%i wide)",
  async (width, height) => {
    const server = start(`many-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Drawing");
    await ask(tab, "I can't draw hands");
    await tab.getByRole("button", { name: "Library, 2" }).click();
    const library = tab.getByRole("dialog", { name: "Library" });
    await library.getByRole("button", { name: "Select several" }).click();
    const bar = library.getByRole("toolbar", { name: "Selected sources" });
    expect(await bar.getByRole("combobox", { name: "Labels" }).isDisabled()).toBe(true);
    await bar.getByRole("button", { name: "Select all 2" }).click();
    await bar.getByText("2 selected").waitFor();
    await bar.getByRole("combobox", { name: "Labels" }).click();
    const beginner = tab.getByRole("option", { name: /^Beginner/ });
    // Only one of the two has it, so the first press gives it to both.
    await beginner.getByText("On 1 of 2").waitFor();
    await shot("many-1-labels");
    await beginner.click();
    await beginner.and(tab.locator("[aria-selected=true]")).waitFor();
    await tab.getByRole("combobox", { name: "Find or name a label" }).fill("This week");
    await tab.getByRole("option", { name: "Create “This week”" }).click();
    await tab.getByRole("option", { name: "This week" }).waitFor();
    await tab.keyboard.press("Escape");
    await shot("many-2-done");
    await bar.getByRole("button", { name: "Done" }).click();
    await bar.waitFor({ state: "detached" });
    const view = async () =>
      (await tab.evaluate(async () => {
        const [space] = await (await fetch("/api/spaces")).json();
        const { sources } = await (await fetch(`/api/spaces/${space.id}`)).json();
        return sources.map((s: { labels: string[] }) => s.labels.toSorted());
      })) as string[][];
    expect(await view()).toEqual([
      ["Beginner", "Japanese", "This week"],
      ["Beginner", "This week"],
    ]);

    await library.getByRole("button", { name: "Select several" }).click();
    await bar.getByRole("button", { name: "Select all 2" }).click();
    await bar.getByRole("combobox", { name: "Move to a folder" }).click();
    await tab.getByRole("combobox", { name: "Find or name a folder" }).fill("Later/Hands");
    await shot("many-3-move");
    await tab.getByRole("option", { name: "Create “Later / Hands”" }).click();
    await tab.getByText("Moved to Later / Hands").waitFor();
    await library.getByRole("button", { name: /^Later/ }).waitFor();
    await tab.getByRole("button", { name: "Undo" }).click();
    await library.getByRole("button", { name: /^Later/ }).waitFor({ state: "detached" });
    await bar.getByRole("button", { name: "Delete" }).click();
    await library.getByText("Nothing saved yet").waitFor();
    await shot("many-4-deleted");
    await tab.getByRole("button", { name: "Undo" }).last().click();
    await library.getByText("Nothing saved yet").waitFor({ state: "detached" });
    expect(await view()).toHaveLength(2);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.concurrent.each([
  [1280, 800],
  [360, 780],
])(
  "a recording plays in the chat, Gemini hears it, and it can be kept (%i wide)",
  async (width, height) => {
    const server = start(`sound-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "Speaking");
    const fixture = (name: string) => join(import.meta.dir, "../test/fixtures", name);
    await tab
      .locator('input[type="file"]')
      .setInputFiles([fixture("tone.webm"), fixture("clip.mp4")]);
    await shot("sound-1-attached");
    await ask(tab, "Keep this. How do I sound?");
    await tab.getByText(/At 0:01 I hear one steady note in tone\.webm/).waitFor();
    await tab.waitForFunction(() => (document.querySelector("audio")?.duration ?? 0) > 0.5);
    await tab.locator("video").waitFor();
    await shot("sound-2-heard");
    const src = await tab.locator("audio").getAttribute("src");
    const part = await tab.evaluate(async (url) => {
      const res = await fetch(url!, { headers: { range: "bytes=10-19" } });
      return [res.status, (await res.bytes()).length, res.headers.get("content-type")];
    }, src);
    expect(part).toEqual([206, 10, "audio/webm"]);
    await tab.getByRole("button", { name: "Library, 1" }).click();
    const library = tab.getByRole("dialog", { name: "Library" });
    await library.getByRole("button", { name: /^My work/ }).click();
    await library
      .getByText(/Your recording/)
      .first()
      .waitFor();
    await shot("sound-3-library");
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

/** Writes a character into the pad, one stroke after the other. */
async function writeIn(pad: Locator, character: string, change = (strokes: Spot[][]) => strokes) {
  // The prompt box lies over the bottom of the chat.
  await pad.evaluate((el) => el.scrollIntoView({ block: "start" }));
  const box = (await pad.boundingBox())!;
  const { mouse } = pad.page();
  for (const line of change(strokesOf(character)!.map(follow))) {
    const go = ([x, y]: Spot) =>
      mouse.move(box.x + (x / 109) * box.width, box.y + (y / 109) * box.height);
    await go(line[0]!);
    await mouse.down();
    for (const spot of line.filter((_, i) => i % 5 === 0)) await go(spot);
    await go(line.at(-1)!);
    await mouse.up();
  }
}

test.each([
  [1280, 800],
  [360, 740],
])(
  "exercises are answered, judged and come back (%i wide)",
  async (width, height) => {
    const name = `exercises-${width}`;
    const server = start(name);
    const { id } = new Store(join(dir, name)).createSpace("Japanese", "learn");
    const { tab, errors, shot } = await open(server.url, width, height);
    let isCut = false;
    await tab.route("**/exercises/**", (route) => (isCut ? route.abort() : route.continue()));
    const press = (label: string) =>
      tab.getByRole("button", { name: label, exact: true }).last().click();
    const see = (text: string | RegExp) => tab.getByText(text).last().waitFor();
    const box = tab.getByPlaceholder(/^Ask, or type/);
    await box.fill("Quiz me");
    await box.press("Enter");
    await see("1 of 8");
    await tab.getByText("Ready when the agent is done.").waitFor({ state: "hidden" });

    // What is typed survives a reload and a lost connection.
    const answer = tab.getByLabel("Your answer");
    await answer.fill("飲みて");
    await tab.reload();
    expect(await answer.inputValue()).toBe("飲みて");
    isCut = true;
    await press("Check");
    await see(/Co-Bench cannot be reached/);
    expect(await answer.inputValue()).toBe("飲みて");
    isCut = false;
    await press("Check");
    await see("Not yet");
    await see("Comes back tomorrow.");
    await shot("exercise-not-yet");
    // The answer can be corrected where it is.
    await answer.fill("飲んで");
    await answer.press("Enter");
    await see("Correct");

    await press("Next");
    await press("会うました");
    await tab.getByLabel("Your correction").fill("会いました");
    await tab.getByLabel(/^Why/).fill("い comes before ました");
    await shot("exercise-fix");
    await press("Check");
    await see("Fixed. The agent still reads your reason.");

    await press("Next");
    const pad = tab.locator("canvas");
    await writeIn(pad, "右", ([a, b, ...rest]) => [b!, a!, ...rest]);
    await press("Check");
    await see("Order: your stroke 1 should be stroke 2.");
    await shot("exercise-order");
    await press("Try again");
    await writeIn(pad, "右");
    await press("Undo");
    await tab.getByLabel("Square to draw in, 4 strokes").waitFor();
    await press("Clear");
    await writeIn(pad, "右");
    await tab.reload();
    await tab.getByLabel("Square to draw in, 5 strokes").waitFor();
    await press("Check");
    await see("All 5 strokes, in the right order and direction.");
    await shot("exercise-right");

    await press("Next");
    await tab.getByText("が", { exact: true }).click();
    await press("Check");
    await see(/You gave no reason/);

    await press("Next");
    await tab.getByLabel("To a friend").fill("ごめん、10分遅れる");
    await tab.getByLabel("To your boss").fill("ごめん、10分遅れます");
    await press("Check");
    await see(/^Saved\. /);

    await press("Next");
    await answer.fill("はい、お願いします");
    await answer.press("Enter");
    await answer.fill("いいえ、大丈夫です");
    await press("Say it");
    await shot("exercise-talk");
    await press("Check");
    await see(/^Saved\. /);

    await press("Next");
    await tab.getByLabel("Your text").fill("京都に行ったことがあります。");
    await tab
      .getByRole("listitem")
      .filter({ hasText: "〜たことがある" })
      .getByText("used", { exact: true })
      .waitFor();
    await press("I don't know");
    await see("No problem. Here it is");

    // After the last one, everything that waits goes to the agent in one message.
    await press("Next");
    await writeIn(pad, "口");
    await press("Check");
    await see("You can use these now. Watch how you say sorry at work.");
    await tab.waitForTimeout(600);
    await shot("exercise-results");
    const sent = new Store(join(dir, name)).turns(id).at(-1)!;
    expect(sent.attachments.map((a) => a.name)).toEqual(["exercise-8.png"]);
    await tab
      .getByRole("button", { name: /^Saying sorry.*Not yet/ })
      .last()
      .click();
    await see("申し訳ありません。10分遅れます。");
    await see("Checked on example.com");
    await shot("exercise-judged");

    // Another day.
    const db = new Database(join(dir, name, "library.db"));
    db.exec(
      "UPDATE practice SET state = json_set(state, '$.due', '2020-01-01') WHERE skill LIKE '%sorry%'",
    );
    db.close();
    await tab.reload();
    await see("1 thing to practice today");
    await shot("practice-notice");
    await press("More");
    await tab.getByRole("menuitem", { name: "Practice, 1" }).click();
    const panel = tab.getByRole("dialog");
    await panel.getByText("Due today, 1").waitFor();
    await shot("practice-panel");
    await panel.getByRole("button", { name: "Stop asking" }).last().click();
    // A double click is not a yes.
    await tab.waitForTimeout(600);
    await panel.getByRole("button", { name: "Stop asking?" }).click();
    await panel.getByText("Learning, 6").waitFor();
    await panel.getByRole("button", { name: "Practice 1 thing" }).click();
    await tab.getByLabel("To your boss").waitFor();
    await tab.getByText("1 thing to practice today").waitFor({ state: "hidden" });
    await tab.goto(server.url.href);
    expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
    await tab.close();
  },
  60_000,
);

test("a pen draws with its pressure, and the hand beside it does not", async () => {
  const server = start("pen");
  const store = new Store(join(dir, "pen"));
  const { id } = store.createSpace("Japanese", "learn");
  const { tab } = await open(server.url, 1280, 800);
  const box = tab.getByPlaceholder(/^Ask, or type/);
  await box.fill("Let me draw");
  await box.press("Enter");
  const pad = tab.locator("canvas");
  await tab.getByText("Ready when the agent is done.").waitFor({ state: "hidden" });
  await tab.getByText("Brush", { exact: true }).click();
  await pad.evaluate((el) => el.scrollIntoView({ block: "start" }));
  const at = (await pad.boundingBox())!;
  const cdp = await tab.context().newCDPSession(tab);
  const pen = (type: string, x: number, force: number) =>
    cdp.send("Input.dispatchMouseEvent", {
      type: type as "mouseMoved",
      x: at.x + x,
      y: at.y + at.height / 2,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
      pointerType: "pen",
      force,
    });
  /** How tall the ink is in one column of the pad. */
  const thick = (x: number) =>
    pad.evaluate((el, left) => {
      const canvas = el as HTMLCanvasElement;
      const scale = canvas.width / canvas.clientWidth;
      const { data } = canvas
        .getContext("2d")!
        .getImageData(Math.round(left * scale), 0, 1, canvas.height);
      return data.filter((v, i) => i % 4 === 3 && v > 127).length;
    }, x);
  await pen("mousePressed", 40, 0.1);
  for (let x = 40; x <= 340; x += 10) await pen("mouseMoved", x, x / 360);
  // A hand comes down beside the pen.
  await pad.dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 9,
    clientX: at.x + 50,
    clientY: at.y + 50,
  });
  await pen("mouseReleased", 340, 0);
  await tab.getByText("Pen found, with pressure.").waitFor();
  await tab.getByLabel("Square to draw in, 1 stroke", { exact: true }).waitFor();
  expect(await thick(300)).toBeGreaterThan((await thick(80)) * 1.5);
  // The pad stays where it is when the line about the pen shows up.
  expect((await pad.boundingBox())!.y).toBe(at.y);
  await tab.getByRole("button", { name: "Check", exact: true }).click();
  await tab.getByText("You can use these now").waitFor();
  const card = store.turns(id)[0]!.cards[0]!;
  const reply = card.kind === "exercises" && card.outcomes[0]!.reply;
  expect(reply && reply.by === "draw" && reply.ink[0]!.some((p) => p[2]! > 0.8)).toBe(true);
  await tab.close();
}, 30_000);

test.each([
  [1280, 800],
  [390, 844],
])(
  "a plan for any goal is made by the agent and changed by hand (%i wide)",
  async (width, height) => {
    const name = `plans-${width}`;
    const server = start(name);
    const { tab, errors, shot } = await open(server.url, width, height);
    await create(tab, "New flat", "Build");
    const store = new Store(join(dir, name));
    const { id } = store.spaces()[0]!;
    const saved = (goal: string) => store.plans(id).find((p) => p.goal === goal)!;
    const titles = (goal: string) =>
      saved(goal).stages.map((s) => s.tasks.map((t) => t.title).join(", "));
    await ask(tab, "Plan my move");
    const card = tab.getByRole("region", { name: "Plan: Move to a new flat" });
    await card.getByText("Look it over.").waitFor();
    // Research, reviews and guesses are only for plans that teach.
    expect(await card.getByText("My guess").count()).toBe(0);
    expect(await card.getByRole("button", { name: "Review my work" }).count()).toBe(0);
    await shot("90-plan-draft");
    await card.getByRole("button", { name: "Use this plan" }).click();
    await tab.getByRole("button", { name: "Plans, 1 late" }).waitFor();
    await ask(tab, "List what to ask the owner");
    await tab.getByRole("region", { name: "Plan: Ask the owner" }).waitFor();
    await ask(tab, "The owner sent the contract");
    await tab.getByText("It no longer waits.").waitFor();
    await tab.getByRole("button", { name: "Plan updated" }).click();
    const panel = tab.getByRole("dialog");
    await panel.getByRole("heading", { name: "Move to a new flat" }).waitFor();
    expect(titles("Move to a new flat")[0]).toBe(
      "Send proof of income, Sign the contract, Read the contract",
    );
    await shot("91-plan");

    // Changed by hand, with a day, and moved to the next part.
    await panel.getByRole("button", { name: /^Read the contract/ }).click();
    // The task that was open closes first.
    await panel.getByText("The last three payslips").waitFor({ state: "detached" });
    await panel.getByRole("button", { name: "Change", exact: true }).click();
    const form = panel.getByRole("form", { name: "Change Read the contract" });
    await form.getByRole("textbox", { name: "Task" }).fill("Read every page");
    await form.getByLabel("Day it has to be done").fill("2030-01-31");
    await form.getByRole("textbox", { name: "Waits until" }).fill("the translation is here");
    await shot("92-plan-task");
    await form.getByRole("button", { name: "Save" }).click();
    await panel.getByText("Waits until the translation is here").waitFor();
    await until(() => titles("Move to a new flat")[0]!.endsWith("Read every page"));
    await panel.getByRole("button", { name: "Change", exact: true }).click();
    await panel.getByRole("button", { name: "Move to the next part" }).click();
    await until(() => titles("Move to a new flat")[1]!.endsWith("Read every page"));
    await tab.getByRole("button", { name: "Undo" }).click();
    await until(() => titles("Move to a new flat")[0]!.endsWith("Read every page"));

    // Several tasks in a row stay in order, also when typed faster than they are saved.
    await panel.getByRole("button", { name: "Add a task" }).first().click();
    const added = panel.getByRole("textbox", { name: "New task" });
    for (const title of ["Buy boxes", "Tell the bank"]) {
      await added.fill(title);
      await added.press("Enter");
    }
    await until(() => titles("Move to a new flat")[0]!.endsWith("Buy boxes, Tell the bank"));
    await panel.getByRole("button", { name: "Done", exact: true }).click();

    await panel.getByRole("button", { name: "All plans" }).click();
    const coming = panel.getByRole("region", { name: "Coming up" });
    await coming.getByText(/^Late/).waitFor();
    await shot("93-plans");
    expect(await tooWide(tab)).toEqual([]);
    await coming.getByRole("checkbox", { name: "Done: Send proof of income" }).click();
    await coming.getByText("Send proof of income").waitFor({ state: "detached" });
    await until(() => saved("Move to a new flat").stages[0]!.tasks[0]!.done);

    // One made by hand starts empty, as a plain list.
    await panel.getByRole("button", { name: "New plan" }).click();
    await panel.getByRole("textbox", { name: "What do you want to reach?" }).fill("Trip to Kyoto");
    await panel.getByRole("button", { name: "Make it" }).click();
    await panel.getByRole("heading", { name: "Trip to Kyoto" }).waitFor();
    await panel.getByRole("button", { name: "Add a task" }).click();
    await panel.getByRole("textbox", { name: "New task" }).fill("Book the train");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await panel.getByText("Book the train").waitFor();
    await panel.getByRole("button", { name: "Done", exact: true }).click();
    await panel.getByRole("button", { name: "Add a part" }).click();
    await panel.getByRole("textbox", { name: "Name of the new part" }).fill("Day one");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await panel.getByRole("button", { name: /^.*Day one/ }).waitFor();
    await until(() => saved("Trip to Kyoto").stages.length === 2);
    expect(saved("Trip to Kyoto").stages.map((s) => s.name)).toEqual(["To do", "Day one"]);
    await shot("94-plan-by-hand");

    // Deleted, then back from the list after a reload.
    await panel.getByRole("button", { name: "Rename or delete" }).click();
    await panel.getByRole("button", { name: "Delete", exact: true }).first().click();
    await panel.getByText("Recently deleted").waitFor();
    await tab.reload();
    await fromMenu(tab, "Plans");
    await panel.getByRole("button", { name: "Restore Trip to Kyoto" }).click();
    await panel.getByRole("button", { name: /^Trip to Kyoto/ }).waitFor();
    expect(titles("Trip to Kyoto")).toEqual(["Book the train", ""]);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test.each([
  [1280, 800],
  [360, 740],
])(
  "chapters of a long chat, and the steps behind an answer (%i wide)",
  async (width, height) => {
    const name = `chapters-${width}`;
    const store = new Store(join(dir, name));
    const { id } = store.createSpace("Drawing", "general");
    const db = new Database(join(dir, name, "library.db"));
    const fill = "Draw the boxes first and the details last. ".repeat(12);
    const answer = `${fill}\n\n## Light\n${fill}\n\n## Shadow\n${fill}`;
    const steps = [
      { kind: "web", detail: "how to start" },
      { kind: "open", detail: `https://example.com/${"a-very-long-address-".repeat(8)}` },
      { kind: "open", detail: "example.com" },
    ];
    const DAY = 86_400_000;
    for (let i = 0; i < 20; i++) {
      const turn = startTurn(store, id, `Question ${i + 1}`);
      const at = Date.now() - Math.floor((19 - i) / 5) * DAY;
      db.query(
        "UPDATE turns SET status = 'done', answer = ?, steps = ?, startedAt = ?, finishedAt = ? WHERE id = ?",
      ).run(
        answer,
        JSON.stringify(i ? [] : steps),
        new Date(at).toISOString(),
        new Date(at + 42_000).toISOString(),
        turn.id,
      );
    }
    db.close();
    store.saveSource(id, {
      url: "https://example.com/boxes",
      title: "All about boxes",
      kind: "page",
      reason: "Long",
      labels: [],
      folder: null,
      image: null,
      text: ["First", "Second", "Third"]
        .map((h) => `## ${h} part\n\n${fill.repeat(4)}`)
        .join("\n\n"),
    });
    const server = start(name);
    const { tab, errors, shot } = await open(server.url, width, height);
    const chat = tab.locator("[data-conversation]");
    await chat.waitFor();
    await chat.evaluate((el) => el.scrollTo(0, 0));
    await tab.getByRole("button", { name: "3 steps, 42 s" }).click();
    await tab.getByText("how to start").waitFor();
    expect(await tooWide(tab)).toEqual([]);
    await shot("chapters-1-steps");

    const isPhone = width < 640;
    const button = tab.getByRole("button", { name: "Chapters" });
    const show = () => (isPhone ? button.click() : button.hover());
    const row = (text: string) => tab.getByRole("link", { name: text, exact: true });
    await show();
    await row("Question 1").waitFor();
    // Other days are one row each, and unfold when you go there.
    expect(await row("Question 20").count()).toBe(0);
    expect(await tooWide(tab)).toEqual([]);
    await shot("chapters-2-list");
    await row("Today, 5 questions").click();
    await row("Question 20").click();
    // Under the bar at the top, and still there after a moment.
    const isAtTop = async (text: string) => {
      const from = (await chat.boundingBox())!.y;
      const question = tab.locator(`[data-chapter="${text}"]`);
      for (let left = 30; left; left--) {
        await tab.waitForTimeout(100);
        if (Math.abs((await question.boundingBox())!.y - from) < 24) return true;
      }
      return false;
    };
    expect(await isAtTop("Question 20")).toBe(true);
    if (isPhone) await chat.evaluate((el) => el.scrollBy(0, -200));
    await tab.mouse.move(width / 2, 200);
    await show();
    await tab.getByLabel("Search the chapters").fill("question 7");
    await row("Question 7").click();
    expect(await isAtTop("Question 7")).toBe(true);
    // At the very end, the floating box covers nothing.
    await tab.mouse.move(width / 2, 200);
    await tab.getByRole("button", { name: "Go to the newest" }).click();
    await tab.getByRole("button", { name: "Go to the newest" }).waitFor({ state: "hidden" });
    await tab.waitForFunction(() => {
      const end = document.querySelector("main")!.getBoundingClientRect().bottom;
      return end <= document.querySelector("footer form")!.getBoundingClientRect().top + 1;
    });
    await shot("chapters-3-end");
    // A long saved page has the same list.
    await tab.getByRole("button", { name: /^Library/ }).click();
    await tab
      .getByRole("button", { name: /All about boxes/ })
      .first()
      .click();
    await tab.getByRole("button", { name: "Read saved copy" }).click();
    const saved = tab.getByRole("dialog", { name: "All about boxes" }).last();
    await saved.getByRole("button", { name: "Chapters" }).click();
    await shot("chapters-4-page");
    expect(await tooWide(tab)).toEqual([]);
    await row("Third part").click();
    const heading = saved.getByRole("heading", { name: "Third part" });
    await tab.waitForTimeout(900);
    expect((await heading.boundingBox())!.y).toBeLessThan(height / 2);
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test("a long chat and a long text do not make typing slow", async () => {
  const server = start("typing");
  const store = new Store(join(dir, "typing"));
  const long = (n: number) => "A box turns **slowly** toward the `light`.\n\n".repeat(n);
  for (const [name, turns] of [
    ["Short", 1],
    ["Long", 80],
  ] as const) {
    const { id } = store.createSpace(name, "learn");
    for (let i = 0; i < turns; i++)
      store.finishTurn({
        ...startTurn(store, id, `Question ${i}`),
        status: "done",
        answer: long(8),
        cards: [
          {
            kind: "steps",
            title: `Boxes ${i}`,
            steps: ["Top", "Side", "Front"].map((title) => ({ title, text: "Draw it." })),
          },
        ],
      });
  }
  const { tab, errors } = await open(server.url, 1280, 800);
  const measure = await tab.context().newCDPSession(tab);
  await measure.send("Performance.enable");
  const spent = async () => {
    const { metrics } = await measure.send("Performance.getMetrics");
    const of = (name: string) => metrics.find((m) => m.name === name)!.value;
    return of("ScriptDuration") + of("LayoutDuration");
  };
  /** What typing 20 characters costs. The best of three, because the computer does other things too. */
  const cost = async () => {
    const tries: number[] = [];
    for (let i = 0; i < 3; i++) {
      const before = await spent();
      await tab.keyboard.type("boxes before details");
      tries.push((await spent()) - before);
    }
    return Math.min(...tries);
  };
  const costs: number[] = [];
  for (const space of store.spaces()) {
    await tab.evaluate((id) => localStorage.setItem("co-bench:space", id), space.id);
    await tab.reload();
    await tab.getByRole("textbox").click();
    await tab.waitForTimeout(1000);
    costs.push(await cost());
  }
  const [a, b] = costs as [number, number];
  // Redrawing the chat on every key made this about ten times as much.
  expect(Math.max(a, b)).toBeLessThan(Math.min(a, b) * 4);

  const box = tab.getByRole("textbox");
  await box.fill("const box = draw(1);\n".repeat(900));
  await tab.waitForTimeout(300);
  expect((await box.boundingBox())!.height).toBeLessThan(400);
  expect(await cost()).toBeLessThan(Math.min(a, b) * 4);

  // A search waits for a pause, and an emptied one shows everything again at once.
  const { id } = store.spaces().find((space) => space.name === "Long")!;
  for (const title of ["Hands", "Boxes"])
    store.saveSource(id, {
      url: `https://example.com/${title}`,
      title,
      kind: "page",
      reason: "R",
      labels: [],
      folder: null,
      text: "Draw it.",
      image: null,
    });
  await tab.evaluate((space) => localStorage.setItem("co-bench:space", space), id);
  await tab.reload();
  let searches = 0;
  tab.on("request", (r) => void (r.url().includes("search") && searches++));
  await tab.getByRole("button", { name: "Library, 2" }).click();
  const library = tab.getByRole("dialog", { name: "Library" });
  await library.getByRole("searchbox").pressSequentially("hands", { delay: 30 });
  await library.getByRole("button", { name: /^Boxes/ }).waitFor({ state: "detached" });
  expect(searches).toBe(1);
  await library.getByRole("searchbox").fill("");
  await library.getByRole("button", { name: /^Boxes/ }).waitFor();
  expect(errors).toEqual([]);
  await tab.close();
  await server.stop(true);
}, 60_000);

test.each([360, 1280])(
  "a video waits for the PC, and its transcript then shows up by itself (%i wide)",
  async (width) => {
    const name = `pc-${width}`;
    const store = new Store(join(dir, name));
    const { id } = store.createSpace("Drawing", "learn");
    // As videos were saved before the PC was set up.
    store.saveSource(id, {
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "How to draw hands",
      kind: "video",
      reason: "Starts from boxes.",
      labels: ["Hands"],
      folder: null,
      text: null,
      image: null,
    });
    let on = false;
    let refuses = true;
    const server = start(name, 60, false, null, {
      connected: async () => on,
      read: async () =>
        refuses ? { text: null, later: "refused" } : { text: "[0:00] The palm is a box." },
    });
    const { tab, errors, shot } = await open(server.url, width, 740);
    await tab.getByRole("button", { name: "Library, 1" }).click();
    const library = tab.getByRole("dialog", { name: "Library" });
    await library.getByText(/Waiting for its transcript/).waitFor();
    await library.getByText("Your PC is not connected").waitFor();
    await library.getByRole("button", { name: "How to set up your PC" }).waitFor();
    expect(await tooWide(tab)).toEqual([]);
    await shot(`${name}-1`);
    on = true;
    await library.getByRole("button", { name: "Try now" }).click();
    await library.getByText("YouTube wants a pause").waitFor();
    expect(await tooWide(tab)).toEqual([]);
    await shot(`${name}-2`);
    refuses = false;
    await library.getByRole("button", { name: "Try now" }).click();
    await library
      .getByText(/Waiting for its transcript|YouTube wants a pause/)
      .first()
      .waitFor({ state: "detached" });
    await library.getByRole("button", { name: /^How to draw hands/ }).click();
    await tab.getByRole("button", { name: "Read transcript" }).click();
    await tab.getByText("The palm is a box.").waitFor();
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
);

test.each([1280, 390])(
  "a transcript in the wrong language is fetched again, and the old one stays until then (%i wide)",
  async (width) => {
    const name = `again-${width}`;
    const store = new Store(join(dir, name));
    const { id } = store.createSpace("Drawing", "learn");
    store.saveSource(id, {
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "How to draw a basic head for beginners",
      kind: "video",
      reason: "Starts from a ball.",
      labels: ["Head"],
      folder: null,
      text: "[0:00] 頭は丸です。",
      image: null,
    });
    const problem = `The PC that fetches transcripts is not connected. ${"never-ends-".repeat(12)}`;
    let answer = Promise.withResolvers<string | null>();
    const server = start(name, 60, false, null, undefined, async (_url, language) => {
      const text = await answer.promise;
      return text
        ? { kind: "video", text: `${text} (${language})`, image: null }
        : { kind: "video", text: null, missing: problem, image: null };
    });
    const { tab, errors, shot } = await open(server.url, width, 740);
    await tab.getByRole("button", { name: "Library, 1" }).click();
    await tab.getByRole("button", { name: /^How to draw a basic head/ }).click();
    await tab.getByText(/Saved today \d\d:\d\d · Video · Head/).waitFor();
    const again = tab.getByRole("button", { name: "Fetch transcript again" });
    await again.click();
    await tab.getByRole("menuitem", { name: "Japanese" }).waitFor();
    expect(await tooWide(tab)).toEqual([]);
    await shot(`${name}-1`);
    await tab.getByRole("menuitem", { name: "English" }).click();
    await tab.getByRole("button", { name: "Fetching…" }).waitFor();
    expect(await tooWide(tab)).toEqual([]);
    await shot(`${name}-2`);
    answer.resolve(null);
    await tab.getByText("The old transcript stays").first().waitFor();
    await tab
      .getByText(/is not connected/)
      .first()
      .waitFor();
    expect(await tooWide(tab)).toEqual([]);
    await shot(`${name}-3`);

    answer = Promise.withResolvers();
    await again.click();
    await tab.getByRole("menuitem", { name: "Spoken language" }).click();
    await tab.getByRole("button", { name: "Fetching…" }).waitFor();
    answer.resolve("[0:00] The head is a ball.");
    await tab.getByText("The new transcript is saved").first().waitFor();
    await tab.getByRole("button", { name: "Read transcript" }).click();
    await tab.getByText("The head is a ball. (spoken)").waitFor();
    expect(await tab.getByText("頭は丸です。").count()).toBe(0);
    // The one failed try answers with an error status, which the browser logs.
    expect(errors.filter((e) => !e.includes("502"))).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);

test("a search shows its hits with their pictures at once, and does not wait for a slow one", async () => {
  const store = new Store(join(dir, "calm-hits"));
  const { id } = store.createSpace("Drawing", "learn");
  const maker = await browser.newPage({ viewport: { width: 480, height: 300 } });
  await maker.setContent("<h1>Hand</h1>");
  const bytes = new Uint8Array(await maker.screenshot({ type: "jpeg" }));
  await maker.close();
  for (const title of ["Hand one", "Hand two", "Palm"])
    store.saveSource(id, {
      url: `https://example.com/${encodeURIComponent(title)}`,
      title,
      kind: "page",
      reason: "R",
      labels: [],
      folder: "Lessons",
      text: "手を描く",
      image: { bytes, type: "image/jpeg" },
    });
  const server = start("calm-hits");
  const { tab, errors } = await open(server.url, 1280, 740);
  let wait = 200;
  await tab.route(/\/pictures?\b|\/image\b/, async (route) => {
    await Bun.sleep(wait);
    await route.continue().catch(() => {});
  });
  await tab.getByRole("button", { name: "Library, 3" }).click();
  const library = tab.getByRole("dialog", { name: "Library" });
  // How many pictures of a new card were still empty when the card came in.
  await tab.evaluate(() => {
    const seen: boolean[] = [];
    Object.assign(window, { seen });
    new MutationObserver((changes) => {
      for (const added of changes.flatMap((c) => [...c.addedNodes]))
        if (added instanceof HTMLElement)
          seen.push(...[...added.querySelectorAll("img")].map((i) => i.complete && !!i.width));
    }).observe(document.body, { childList: true, subtree: true });
  });
  const seen = () => tab.evaluate(() => (window as unknown as { seen: boolean[] }).seen.splice(0));
  await library.getByRole("searchbox", { name: "Search the library" }).fill("hand");
  await library.getByRole("button", { name: /^Hand one/ }).waitFor();
  expect(await seen()).toEqual([true, true]);
  wait = 5000;
  await library.getByRole("searchbox", { name: "Search the library" }).fill("palm");
  await library.getByRole("button", { name: /^Palm/ }).waitFor({ timeout: 3000 });
  expect(errors).toEqual([]);
  await tab.close();
  await server.stop(true);
}, 60_000);

test.each([1280, 390])(
  "a task shows from when to when it was worked on, and every day can be corrected (%i wide)",
  async (width) => {
    const name = `history-${width}`;
    const store = new Store(join(dir, name));
    const { id } = store.createSpace("Drawing", "learn");
    const today = Temporal.Now.plainDateISO();
    const day = (ago: number) => today.subtract({ days: ago }).toString();
    const text = (ago: number) =>
      today.subtract({ days: ago }).toLocaleString("en", {
        month: "short",
        day: "numeric",
        ...(today.subtract({ days: ago }).year !== today.year && { year: "numeric" }),
      });
    store.addPlan(id, {
      goal: "Draw a hand",
      learning: false,
      stages: [
        {
          id: "s",
          name: "",
          tasks: [
            {
              id: "t",
              title: "Draw ten hands",
              done: false,
              updates: [{ id: "u", day: day(3), note: "Three hands from my left hand" }],
            },
            { id: "next", title: "Draw a fist", done: false },
          ],
        },
      ],
    });
    const server = start(name);
    const { tab, errors, shot } = await open(server.url, width, 800);
    await (width < 640
      ? fromMenu(tab, "Plans")
      : tab.getByRole("button", { name: /^Plans/ }).click());
    const panel = tab.getByRole("dialog");
    await panel.getByText("Draw a hand").first().click();
    await panel.getByText(`Started ${text(3)}`).waitFor();
    const history = panel.getByRole("region", { name: "History" }).first();
    await history.getByText("Three hands from my left hand").waitFor();

    await history.getByRole("button", { name: "Add an update" }).click();
    await history.getByLabel("What did you do?").fill("Five more hands");
    await history.getByLabel("Day", { exact: true }).fill(day(-1));
    expect(await history.getByRole("button", { name: "Save" }).isDisabled()).toBe(true);
    await history.getByLabel("Day", { exact: true }).fill(day(2));
    expect(await tooWide(tab)).toEqual([]);
    await shot(`${name}-1`);
    await history.getByRole("button", { name: "Save" }).click();
    await history.getByText("Five more hands").waitFor();
    await history.getByRole("button", { name: /^Change: Three hands/ }).click();
    await history.getByLabel("Day", { exact: true }).fill(day(4));
    await history.getByRole("button", { name: "Save" }).click();
    await panel.getByText(`Started ${text(4)}`).waitFor();

    await panel.getByRole("checkbox", { name: /Draw ten hands/ }).click();
    await panel.getByText(`${text(4)} to ${text(0)}`).waitFor();
    // Finished yesterday, and only ticked today. The next task opened by itself.
    await tab.waitForTimeout(900);
    await panel.getByRole("button", { name: /^Draw ten hands/ }).click();
    await history.getByText("Finished").waitFor();
    await history.getByRole("button", { name: /^Change: Finished/ }).click();
    await history.getByLabel("Day", { exact: true }).fill(day(1));
    await history.getByRole("button", { name: "Save" }).click();
    await panel.getByText(`${text(4)} to ${text(1)}`).waitFor();
    await tab.waitForTimeout(600);
    expect(await tooWide(tab)).toEqual([]);
    await shot(`${name}-2`);
    await tab.getByRole("button", { name: "Undo" }).last().click();
    await panel.getByText(`${text(4)} to ${text(0)}`).waitFor();
    // Two on one day, each with its time.
    for (const note of ["In the morning", "At night"]) {
      await history.getByRole("button", { name: "Add an update" }).click();
      await history.getByLabel("What did you do?").fill(note);
      await history.getByRole("button", { name: "Save" }).click();
      await history
        .getByRole("button", { name: new RegExp(`^Change: ${note}, Today \\d\\d:\\d\\d`) })
        .waitFor();
    }
    await tab.reload();
    expect(store.plans(id)[0]!.stages[0]!.tasks[0]).toMatchObject({
      done: true,
      updates: [
        { day: day(2), note: "Five more hands" },
        { day: day(4), note: "Three hands from my left hand" },
        { day: day(0), note: "In the morning" },
        { day: day(0), note: "At night" },
      ],
    });
    expect(errors).toEqual([]);
    await tab.close();
    await server.stop(true);
  },
  60_000,
);
