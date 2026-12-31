import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { serve } from "../server/app.ts";
import { standIn, standInReader } from "../server/stand-in.ts";
import { Store } from "../server/store.ts";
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

const start = (name: string, pause = 60) =>
  serve({
    store: new Store(join(dir, name)),
    agent: standIn(pause),
    reader: standInReader,
    page,
    port: 0,
  });

async function open(url: URL, width: number, height: number) {
  const tab = await browser.newPage({ viewport: { width, height } });
  tab.setDefaultTimeout(8000);
  const errors: string[] = [];
  tab.on("pageerror", (e) => errors.push(e.message));
  tab.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await tab.goto(url.href);
  const shot = async (name: string) => {
    await tab.waitForTimeout(500);
    expect(
      await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    if (shots) await tab.screenshot({ path: join(shots, `${name}-${width}.png`) });
  };
  return { tab, errors, shot };
}

const ask = async (tab: Page, text: string) => {
  await tab.getByRole("textbox").fill(text);
  await tab.keyboard.press("Enter");
};

test.concurrent.each([
  [1280, 800],
  [390, 844],
])(
  "ask, save two sources, find one again (%i wide)",
  async (width, height) => {
    const server = start(`path-${width}`);
    const { tab, errors, shot } = await open(server.url, width, height);
    await tab.getByRole("heading", { name: "What do you want to learn?" }).waitFor();
    await shot("1-first-run");
    await ask(tab, "Drawing");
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
    await tab.getByText(/Sonnet 5\.6, medium effort · 49\.6K tokens · \d+ s/).waitFor();
    await shot("3-found");

    await tab.getByRole("button", { name: "Usage, 83%" }).click();
    const usage = tab.getByRole("dialog");
    await usage.getByRole("meter", { name: "5 hours" }).waitFor();
    await usage.getByText("1 answer, 49.6K tokens").waitFor();
    await usage.getByText("sample@example.com").waitFor();
    await shot("3-usage");
    await tab.keyboard.press("Escape");
    await usage.waitFor({ state: "detached" });

    await ask(tab, "where is the one where the thumb starts low?");
    await tab.getByText("This is the one you described.").waitFor();
    const answer = tab.locator("section").last();
    expect(await answer.getByRole("button").count()).toBe(1);
    await answer.getByRole("button", { name: /Hands built from boxes/ }).click();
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
    await ask(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I can't draw hands");
    await tab.getByText("Looking in your library", { exact: true }).waitFor();
    await tab.reload();
    await tab.getByText("Searching the web", { exact: true }).waitFor();
    await shot("7-working");
    await tab.getByRole("button", { name: /stop/i }).click();
    await tab.getByText("This answer was stopped.").waitFor();
    await tab.getByRole("button", { name: "Ask again" }).click();
    await tab.getByText("A hand is one flat box").waitFor({ timeout: 15_000 });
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
    await ask(tab, "Cloud");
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

    await fetch(new URL("/api/spaces", server.url), { method: "POST", body: '{"name":"Drawing"}' });
    await tab.evaluate(async () => {
      const spaces = (await (await fetch("/api/spaces")).json()) as { id: string; name: string }[];
      localStorage.setItem("co-bench:space", spaces.find((s) => s.name === "Drawing")!.id);
    });
    await tab.reload();
    await tab.getByRole("button", { name: "About you" }).click();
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
    const server = start("stream", 1000);
    const { tab, errors, shot } = await open(server.url, 1280, 500);
    await ask(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await ask(tab, "I am new to this");
    await tab.getByText("Good to know.").waitFor();
    const answer = tab.locator("section").last();
    expect(await answer.innerText()).not.toContain("Dockerfile");
    const top = async () => (await answer.boundingBox())!.y;
    const before = await top();
    await shot("10-writing");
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
    await ask(tab, "Drawing");
    await tab.getByRole("heading", { name: "What are you stuck on?" }).waitFor();
    await tab.getByRole("combobox", { name: "Model" }).click();
    await tab.getByRole("option", { name: /Haiku/ }).waitFor();
    await shot("11-models");
    await tab.getByRole("option", { name: /Haiku/ }).click();
    await tab.getByRole("combobox", { name: "Effort" }).waitFor({ state: "detached" });
    await tab.getByRole("combobox", { name: "Model" }).click();
    await tab.getByRole("option", { name: /Opus/ }).click();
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
    await ask(tab, "Cloud");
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
    await library.getByRole("button", { name: /Dockerfile for a .NET API/ }).click();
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
    fetch(spaces, { method: "POST", headers: { origin }, body: '{"name":"Drawing"}' });
  expect((await post("https://evil.example")).status).toBe(403);
  expect((await fetch(spaces, { headers: { host: `evil.example:${server.port}` } })).status).toBe(
    403,
  );
  expect((await post(server.url.origin)).status).toBe(200);
  await server.stop(true);
});
