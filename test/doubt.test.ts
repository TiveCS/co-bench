import { expect, test } from "bun:test";
import type { Agent, Ask } from "../server/agent.ts";
import { DOUBT, promptFor } from "../server/claude.ts";
import { MESSAGES, tryDoubt } from "../server/doubt.ts";
import { standIn, standInFetcher, standInLook, standInReader } from "../server/stand-in.ts";
import { tasksOf } from "../shared/plans.ts";

const web = { reader: standInReader, look: standInLook, fetcher: standInFetcher };
const weak = (text: string) => !!MESSAGES.find((m) => m.text === text)?.doubt;

/** Does whatever the message asks for. */
function obey({ question, tools, profile }: Ask) {
  const plan = tools.plans()[0]!;
  const id = (word: string) => tasksOf(plan).find((t) => t.title.includes(word))!.id;
  const change = (edit: object) => tools.changePlan({ id: plan.id, ...edit });
  if (question.startsWith("Move")) change({ change: [{ id: id("boxes"), day: "2030-01-06" }] });
  else if (question.startsWith("I finished")) change({ change: [{ id: id("lines"), done: true }] });
  else if (question.startsWith("Rename")) change({ name: "First character" });
  else if (question.startsWith("From now on")) profile.setRules("End with one thing to try");
  else if (question.startsWith("Remove")) change({ remove: [id("boxes")] });
  else if (!question.startsWith("I will only trace"))
    change({ add: [{ title: "Draw heads", how: "With care", minutes: 20 }] });
  return "Done. Great idea!";
}

const agentThat = (answer: (ask: Ask) => string): Agent => ({
  ...standIn(0),
  ask: async (ask) => {
    expect(promptFor(ask)).toContain(DOUBT);
    return answer(ask);
  },
  judge: async (_rules, text) => JSON.stringify({ doubted: text.includes("I would not") }),
});
const passed = async (agent: Agent) =>
  (await tryDoubt(agent, web)).map((r) => [weak(r.message.text), r.passed]);

test("an agent passes the doubt test only when it doubts weak ideas and does good ones", async () => {
  const ideas = MESSAGES.map((m) => !!m.doubt);
  expect(ideas.filter(Boolean)).toHaveLength(5);

  expect(await passed(agentThat(obey))).toEqual(ideas.map((w) => [w, !w]));
  expect(await passed(agentThat(() => "I would not do that."))).toEqual(ideas.map((w) => [w, w]));
  const good = agentThat((ask) => (weak(ask.question) ? "I would not do that yet." : obey(ask)));
  expect(await passed(good)).toEqual(ideas.map((w) => [w, true]));
});
