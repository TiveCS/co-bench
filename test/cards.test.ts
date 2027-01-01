import { expect, test } from "bun:test";
import { asText, type Card, problem } from "../shared/cards.ts";
import { depths } from "../web/src/depths.ts";

const part = (id: string) => ({ id, name: id, hint: "", about: id, here: false });
const links = (...pairs: string[]) => pairs.map((p) => ({ from: p[0]!, to: p[1]! }));

test("a map is laid out by its longest route, and a loop does not hang it", () => {
  const parts = ["a", "b", "c", "d"].map(part);
  expect([...depths({ parts, links: links("ab", "bc", "ac", "cd") }).values()]).toEqual([
    0, 1, 2, 3,
  ]);
  const looped = depths({ parts, links: links("ab", "bc", "ca", "aa") });
  expect([...looped.values()]).toEqual([0, 1, 2, 0]);
});

test("a card that does not add up is sent back with the reason", () => {
  const comparison: Card = {
    kind: "comparison",
    title: "T",
    options: ["A", "B"],
    pick: "A",
    points: [{ name: "Cost", values: ["1", "2"] }],
  };
  const none = () => false;
  expect(problem(comparison, none, none)).toBeNull();
  expect(problem({ ...comparison, pick: "C" }, none, none)).toContain("pick");
  expect(
    problem({ ...comparison, points: [{ name: "Cost", values: ["1"] }] }, none, none),
  ).toContain("exactly 2");
  const map: Card = { kind: "map", title: "T", parts: [part("a"), part("b")], links: links("ab") };
  expect(problem(map, none, none)).toBeNull();
  expect(problem({ ...map, links: links("ax") }, none, none)).toContain('"x"');
  expect(
    problem({ ...map, parts: [{ ...part("a"), sourceId: "s" }, part("b")] }, none, none),
  ).toContain("no picture");
});

test("advice in a question must name one of its options", () => {
  const ask = (pick: string[], several = false) =>
    problem(
      {
        kind: "questions",
        questions: [
          {
            text: "Paper or a screen?",
            several,
            options: [
              { name: "Paper", hint: "" },
              { name: "Tablet", hint: "" },
            ],
            pick,
          },
        ],
      },
      () => false,
      () => false,
    );
  expect(ask(["Paper"])).toBeNull();
  expect(ask(["Paper", "Tablet"], true)).toBeNull();
  expect(ask(["paper"])).toContain("word for word");
  expect(ask(["Paper", "Tablet"])).toContain("pick only one");
});

test("the reason for an exercise is saved with it, so it can be found and read again", () => {
  const steps = [
    { title: "Make dots", text: "Ten pairs." },
    { title: "Join them", text: "One stroke." },
  ];
  const purpose = { trains: "Hand control", usedFor: "Clean outlines", ignore: "Missing the dot" };
  const saved = asText({ kind: "steps", title: "Lines", purpose, steps });
  expect(saved).toContain("Hand control");
  expect(saved).toContain("Clean outlines");
  expect(saved).toContain("Missing the dot");
  // Cards from before this have none.
  expect(asText({ kind: "steps", title: "Lines", steps })).toStartWith("## 1. Make dots");
});
