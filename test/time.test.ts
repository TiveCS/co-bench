import { expect, test } from "bun:test";
import { dayKey, dayTitle, timeText } from "../web/src/time.ts";

test("a moment is told on the clock of the device, as short as it can be", () => {
  // Without a Z, this is the device's own time.
  const now = new Date("2027-01-01T21:04:00");
  const say = (local: string) => timeText(new Date(local).toISOString(), now);
  expect(say("2027-01-01T00:05:00")).toBe("today 00:05");
  expect(say("2026-12-31T23:59:00")).toBe("yesterday 23:59");
  expect(say("2027-01-02T09:00:00")).toBe("tomorrow 09:00");
  expect(say("2027-01-05T09:00:00")).toBe("Tue 09:00");
  expect(say("2027-02-05T09:00:00")).toBe("Feb 5, 09:00");
  expect(say("2026-12-20T09:00:00")).toBe("Dec 20, 2026, 09:00");
});

test("a day has the name you would use for it", () => {
  const now = new Date("2027-01-01T21:04:00");
  const name = (local: string) => dayTitle(dayKey(new Date(local).toISOString()), now);
  expect(name("2027-01-01T00:05:00")).toBe("Today");
  expect(name("2026-12-31T23:59:00")).toBe("Yesterday");
  expect(name("2026-12-20T09:00:00")).toBe("Dec 20, 2026");
});
