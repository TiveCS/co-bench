import { expect, test } from "bun:test";
import {
  findInConversation,
  isCostly,
  nameFiles,
  openMessage,
  whileAway,
  summary,
} from "../server/conversation.ts";
import type { Turn } from "../shared/types.ts";

const turn = (question: string, answer: string, more: Partial<Turn> = {}): Turn => ({
  id: question,
  spaceId: "s",
  question,
  attachments: [],
  about: [],
  status: "done",
  steps: [],
  answer,
  cards: [],
  sources: [],
  error: null,
  planLimit: null,
  usage: null,
  workers: [],
  repeat: null,
  startedAt: null,
  finishedAt: null,
  ...more,
});
const long = Array.from({ length: 20 }, (_, i) => turn(`Question ${i + 1}`, `Answer ${i + 1}.`));

const utc = (at: string) => at.slice(0, 10);

test("a summary has the newest answers in full and a line for each older question", () => {
  expect(summary([], utc)).toBeNull();
  expect(summary([turn("Lost", "")], utc)).toBeNull();
  const text = summary([...long.slice(0, 19), turn("Huge", "x".repeat(9_000))], utc)!;
  expect(text).toContain("\n8. Question 8\n");
  expect(text).not.toContain("Answer 8.");
  expect(text).toContain("(9) User: Question 9\nYou: Answer 9.");
  expect(text).toContain("the rest is in message 20");
  expect(text.length).toBeLessThan(7_000);
});

test("earlier messages come with the day they were sent", () => {
  const on = (day: string, question: string) =>
    turn(question, "Good.", { startedAt: `${day}T05:00:00.000Z` });
  const history = [on("2027-01-01", "I drew ten hands"), on("2027-01-02", "And five more")];
  expect(summary(history, utc)).toContain("(1) [2027-01-01] User: I drew ten hands");
  expect(whileAway(history, utc)).toContain("[2027-01-02] User: And five more");
  expect(findInConversation(history, "ten hands", utc)).toStartWith("Message 1: [2027-01-01] ");
  expect(openMessage(history, 2, utc).text).toStartWith("[2027-01-02] User: And five more");
});

test("what a summary leaves out can be found and opened", () => {
  const drawing = "<svg>lines</svg>";
  const image = { width: 1, height: 1 };
  const history = [
    ...long,
    turn("My hand", "The **thumb** is too high.", {
      attachments: [
        { id: "p", name: "hand.png", size: 1, image, mime: null },
        { id: "m", name: "talk.mp3", size: 1, image: null, mime: "audio/mpeg" },
      ],
      cards: [
        {
          kind: "steps",
          id: "c",
          title: "Move it",
          steps: [{ title: "Lower it", text: "", drawing }],
        } as never,
      ],
    }),
  ];
  expect(findInConversation(history, "lower THUMB", utc)).toStartWith("Message 21:");
  expect(findInConversation(history, "answer 3.", utc)).toContain("Message 3:");
  expect(findInConversation(history, "never said", utc)).toContain("No earlier message");
  const { text, pictures } = openMessage(history, 21, utc);
  expect(text).toContain("Lower it");
  expect(text).not.toContain("<svg>");
  expect(text).toContain('[attached audio "talk.mp3", id m]');
  expect(pictures.map((p) => p.id)).toEqual(["p"]);
  expect(() => openMessage(history, 22, utc)).toThrow("The last one is 21");
});

test("only a long conversation that was left for an hour is worth a summary", () => {
  const now = Date.now();
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  expect(isCostly(null, now)).toBe(false);
  expect(isCostly({ tokens: 90_000, at: at(59) }, now)).toBe(false);
  expect(isCostly({ tokens: 20_000, at: at(600) }, now)).toBe(false);
  expect(isCostly({ tokens: 90_000, at: at(61) }, now)).toBe(true);
});

test("a file says what it is", () => {
  expect(
    nameFiles([
      { id: "1", name: "a.pdf" },
      { id: "2", name: "b.mp4", mime: "video/mp4" },
    ]),
  ).toBe('[attached "a.pdf", id 1] [attached video "b.mp4", id 2]');
});
