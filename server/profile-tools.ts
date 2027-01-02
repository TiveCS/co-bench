import type { Fact, Step } from "../shared/types.ts";
import type { Store } from "./store.ts";

/** What the agent can do with what it knows about the user, during one turn. */
export class ProfileTools {
  #store: Store;
  #spaceId: string;
  #onStep: (step: Step) => void;

  constructor(store: Store, spaceId: string, onStep: (step: Step) => void) {
    this.#store = store;
    this.#spaceId = spaceId;
    this.#onStep = onStep;
  }

  facts(): Fact[] {
    return this.#store.facts(this.#spaceId);
  }

  factsNow(): string {
    return this.facts()
      .map(
        (f) =>
          `- ${f.topic} (${f.everywhere ? "every space" : "this space"}, ${this.#store.dayOf(f.updatedAt)}): ${f.text}`,
      )
      .join("\n");
  }

  rules(): string {
    return this.#store.rules(this.#spaceId);
  }

  setRules(rules: string): string {
    this.#store.setRules(this.#spaceId, rules.trim());
    this.#onStep({ kind: "rules", detail: rules.trim().split("\n").at(-1) ?? "" });
    return "Kept. The user can see and change them under Rules.";
  }

  remember(fact: Pick<Fact, "topic" | "text" | "everywhere">): string {
    this.#store.saveFact(this.#spaceId, fact);
    this.#onStep({ kind: "remember", detail: `${fact.topic}: ${fact.text}` });
    return "Remembered. The user can see and change it under About you.";
  }

  forget(topic: string, everywhere: boolean): string {
    return this.#store.removeFact(this.#spaceId, topic, everywhere)
      ? "Forgotten."
      : `There is no "${topic}" there.`;
  }
}
