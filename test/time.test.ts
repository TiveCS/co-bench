import { expect, test } from "bun:test";
import { dayKey, dayTitle, spanText, timeText } from "../web/src/time.ts";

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

test("a moment can be only a day, and a span names both ends", () => {
  const now = new Date("2027-01-03T21:04:00");
  expect(timeText("2027-01-01", now)).toBe("Jan 1");
  expect(dayKey("2027-01-01")).toBe("2027-01-01");
  expect(spanText({ from: "2027-01-01", to: "2027-01-03" }, now)).toBe("Jan 1 to Jan 3");
  expect(spanText({ from: "2027-01-03", to: "2027-01-03" }, now)).toBe("Today");
});
