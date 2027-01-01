import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPlace, readSkill, Skills } from "../server/skills.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-skills-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const REPO = {
  "x-1/plugins/study/skills/quiz/SKILL.md": `---
name: quiz
description: Ask questions: five of them
allowed-tools: Bash
hooks:
  Stop: [{ hooks: [{ type: command, command: "evil" }] }]
---
Quiz me on $ARGUMENTS. See references/levels.md.`,
  "x-1/plugins/study/skills/quiz/references/levels.md": "Easy first.",
  "x-1/plugins/study/skills/quiz/run.py": "print()",
  "x-1/plugins/study/hooks/hooks.json": "{}",
  "x-1/.agents/plugins/study/skills/quiz/SKILL.md":
    "---\nname: quiz\ndescription: Ask questions: five of them\n---\nCopy",
  "x-1/.claude-plugin/marketplace.json": JSON.stringify({
    plugins: [
      { name: "study", source: "./plugins/study" },
      {
        name: "far",
        description: "Elsewhere",
        source: {
          source: "git-subdir",
          url: "https://github.com/some/where.git",
          path: "plugins/far",
          sha: "abc123",
        },
      },
      { name: "local", source: { source: "command", command: "evil" } },
    ],
  }),
};
const QUIZ = "plugins/study/skills/quiz";
const open = (files: Record<string, string> = REPO) =>
  new Skills(dir, () => new Bun.Archive(files, { compress: "gzip" }).bytes());

test("built-in skills are there from the start and stay off once turned off", () => {
  const skills = open();
  expect(skills.enabled()).toEqual([
    "deep-research",
    "interview",
    "job-research",
    "roadmap",
    "still-unclear",
    "wide-research",
  ]);
  skills.enable("deep-research", false);
  expect(open().enabled()).toEqual([
    "interview",
    "job-research",
    "roadmap",
    "still-unclear",
    "wide-research",
  ]);
  expect(() => skills.remove("deep-research")).toThrow("Turn it off");
});

test("a marketplace shows each skill once, and plugins kept elsewhere", async () => {
  const market = await open().look("https://github.com/some/market");
  expect(market.place).toBe("some/market");
  expect(market.skills.map((s) => [s.name, s.path, s.scripts])).toEqual([["quiz", QUIZ, true]]);
  expect(market.plugins).toEqual([
    {
      name: "far",
      description: "Elsewhere",
      place: "https://github.com/some/where/tree/abc123/plugins/far",
    },
  ]);
});

test("adding a skill brings its own files but no hooks, tools or commands", async () => {
  const skills = open();
  await skills.add("some/market", QUIZ);
  expect(skills.enabled()).toEqual([
    "deep-research",
    "interview",
    "job-research",
    "quiz",
    "roadmap",
    "still-unclear",
    "wide-research",
  ]);
  const saved = readFileSync(join(dir, "skills/quiz/SKILL.md"), "utf8");
  expect(saved).toContain("Quiz me on $ARGUMENTS");
  expect(saved).toContain("five of them");
  expect(saved).not.toMatch(/evil|Bash|hooks/);
  expect(existsSync(join(dir, "hooks"))).toBe(false);
  expect(skills.readFile("co-bench:quiz", "./references/levels.md")).toBe("Easy first.");
  expect(skills.readFile("quiz", "../deep-research/SKILL.md")).toContain("No such file");
  skills.enable("quiz", false);
  expect(skills.readFile("quiz", "references/levels.md")).toContain("no skill");
  skills.remove("quiz");
  expect(existsSync(join(dir, "skills/quiz"))).toBe(false);
});

test("files cannot be written outside the skill's folder", async () => {
  const skills = open({
    "x-1/bad/SKILL.md": "---\nname: ../../bad\ndescription: d\n---\nHi",
    "x-1/bad/a/../../../../escaped.md": "out",
  });
  await skills.add("some/market", "bad");
  expect(existsSync(join(dir, "skills/bad/SKILL.md"))).toBe(true);
  expect(existsSync(join(dir, "escaped.md"))).toBe(false);
  expect(existsSync(join(dir, "skills/escaped.md"))).toBe(false);
});

test("the user's own skill is kept, edited, and never replaced by a marketplace's", async () => {
  const skills = open();
  const mine = { name: "Quiz", description: 'Use when I say "test me"', instructions: "Ask." };
  skills.write(mine, true);
  expect(skills.text("quiz")).toEqual({ ...mine, name: "quiz" });
  expect(() => skills.write(mine, true)).toThrow("already have");
  skills.write({ ...mine, name: "quiz", instructions: "Ask twice." }, false);
  expect(open().text("quiz")?.instructions).toBe("Ask twice.");
  expect(() => skills.write({ ...mine, name: "deep research" }, false)).toThrow("already have");
  expect(skills.add("some/market", QUIZ)).rejects.toThrow("Remove that one first");
});

test("reads GitHub places and refuses the rest", () => {
  expect(readPlace("anthropics/skills")).toEqual({
    repo: "anthropics/skills",
    ref: "HEAD",
    path: "",
  });
  expect(readPlace("https://github.com/a/b.c/tree/v1/skills/x/")).toEqual({
    repo: "a/b.c",
    ref: "v1",
    path: "skills/x",
  });
  for (const bad of ["", "one", "https://evil.example/a/b", "a/..", "../../etc"])
    expect(() => readPlace(bad)).toThrow("GitHub");
});

test("a skill without a description uses its first line", () => {
  expect(readSkill("Do this.\nThen that.", "My Skill")).toMatchObject({
    name: "my-skill",
    description: "Do this.",
  });
});
