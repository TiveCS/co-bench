import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/store.ts";

let dir: string;
let store: Store;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "co-bench-profile-"));
  store = new Store(dir);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true });
});
const known = (space: string) => store.facts(space).map((f) => `${f.topic}: ${f.text}`);

test("shares a fact with every space, and keeps a space's own facts apart", () => {
  const [cloud, drawing] = [
    store.createSpace("Cloud", "learn").id,
    store.createSpace("Drawing", "learn").id,
  ];
  store.saveFact(cloud, { topic: "Work", text: "Developer", everywhere: true });
  store.saveFact(cloud, { topic: "Level", text: "Runs a VPS", everywhere: false });
  store.saveFact(drawing, { topic: "Level", text: "Beginner", everywhere: false });
  expect(known(cloud)).toEqual(["Work: Developer", "Level: Runs a VPS"]);
  expect(known(drawing)).toEqual(["Work: Developer", "Level: Beginner"]);
});

test("newer news about a topic replaces the older, whatever the letter case", () => {
  const cloud = store.createSpace("Cloud", "learn").id;
  store.saveFact(cloud, { topic: "Work", text: "Student", everywhere: true });
  store.saveFact(cloud, { topic: "work", text: "Developer", everywhere: true });
  expect(known(cloud)).toEqual(["Work: Developer"]);
  expect(store.removeFact(cloud, "WORK", false)).toBe(false);
  expect(store.removeFact(cloud, "WORK", true)).toBe(true);
  expect(known(cloud)).toEqual([]);
});
