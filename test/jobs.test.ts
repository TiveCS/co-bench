import { expect, test } from "bun:test";
import { gapsOf, jobKey, payOf, recommended, type Vacancy } from "../shared/jobs.ts";
import { nextRun, toWhen, type When, whenText } from "../shared/schedule.ts";

const job = (more: Partial<Vacancy> = {}): Vacancy => ({
  id: crypto.randomUUID(),
  url: "https://example.com/jobs/1",
  title: "Backend developer",
  company: "Sample",
  place: "Tokyo",
  remote: null,
  pay: null,
  language: null,
  visa: null,
  experience: null,
  skills: [],
  fit: "strong",
  why: "It asks for Python.",
  gaps: [],
  checked: true,
  status: "new",
  note: null,
  foundAt: "2027-01-04T00:00:00.000Z",
  closedAt: null,
  ...more,
});

test("the next run is on the user's clock, and never now", () => {
  const monday: When = { every: "week", days: [1], time: "07:00" };
  const next = (from: string, zone = "Asia/Jakarta") => nextRun(monday, zone, new Date(from));
  // 07:00 in Jakarta is midnight in UTC.
  expect(next("2027-01-01T00:00:00Z")).toBe("2027-01-04T00:00:00.000Z");
  expect(next("2027-01-03T23:59:59Z")).toBe("2027-01-04T00:00:00.000Z");
  expect(next("2027-01-04T00:00:00Z")).toBe("2027-01-11T00:00:00.000Z");
  // Clocks in Berlin go forward on the last Sunday of March.
  expect(next("2027-03-23T00:00:00Z", "Europe/Berlin")).toBe("2027-03-29T05:00:00.000Z");
  expect(whenText(monday)).toBe("Every Monday at 07:00");
  expect(whenText({ every: "week", days: [1, 2, 3, 4, 5], time: "18:30" })).toBe(
    "Every workday at 18:30",
  );
});

test("once a month also works in short months, and once means once", () => {
  const next = (when: When, from: string) => nextRun(when, "Asia/Jakarta", new Date(from));
  const last: When = { every: "month", day: 31, time: "07:00" };
  expect(next(last, "2027-01-31T00:00:00Z")).toBe("2027-02-28T00:00:00.000Z");
  expect(next(last, "2027-02-28T00:00:00Z")).toBe("2027-03-31T00:00:00.000Z");
  expect(whenText(last)).toBe("Every month on the 31st, or the last day, at 07:00");
  const once: When = { every: "once", date: "2027-01-02", time: "08:00" };
  expect(next(once, "2027-01-01T00:00:00Z")).toBe("2027-01-02T01:00:00.000Z");
  expect(next(once, "2027-01-02T01:00:00Z")).toBeNull();
  expect(whenText(once)).toBe("Once, Sat, 2 Jan 2027 at 08:00");
  expect(() => toWhen({ time: "08:00" })).toThrow("Give one of");
  expect(() => toWhen({ time: "08:00", days: [1], dayOfMonth: 2 })).toThrow("Give one of");
});

test("one ad has one key, whatever is added to its address", () => {
  expect(jobKey("https://www.example.com/jobs/1/?utm_source=x&ref=y#apply")).toBe(
    jobKey("https://example.com/jobs/1"),
  );
  expect(jobKey("https://example.com/jobs?id=1")).not.toBe(jobKey("https://example.com/jobs?id=2"));
});

test("average pay counts only ads that name it, each currency on its own", () => {
  const yen = (min: number, max: number | null, per: "year" | "month" | "hour" = "year") =>
    job({ pay: { min, max, currency: "JPY", per } });
  const [first, second, ...rest] = payOf([
    yen(6_000_000, 8_000_000),
    yen(500_000, null, "month"),
    yen(3_000, null, "hour"),
    job(),
    job({ pay: { min: 50_000, max: null, currency: "EUR", per: "year" } }),
  ]);
  expect(first).toMatchObject({ currency: "JPY", average: 6_500_000, ads: 2 });
  expect(second).toMatchObject({ currency: "EUR", ads: 1 });
  expect(rest).toEqual([]);
  expect(payOf([job()])).toEqual([]);
});

test("gaps count each open job once, and what is required comes first", () => {
  const plus = (name: string) => ({
    name,
    asks: `some ${name}`,
    has: null,
    required: false,
    learn: true,
  });
  const must = (name: string) => ({
    name,
    asks: `some ${name}`,
    has: null,
    required: true,
    learn: true,
  });
  const jobs = [
    job({ gaps: [must("Japanese N2"), plus("AWS")] }),
    job({ gaps: [plus("aws"), plus("AWS")] }),
    job({ gaps: [plus("AWS")] }),
    job({ gaps: [must("Rust")], status: "no" }),
    job({ gaps: [must("Rust")], closedAt: "2027-01-05T00:00:00.000Z" }),
  ];
  expect(gapsOf(jobs)).toEqual([
    { name: "Japanese N2", jobs: 1, required: 1, learn: true, asks: ["some Japanese N2"] },
    { name: "AWS", jobs: 3, required: 0, learn: true, asks: ["some AWS"] },
  ]);
});

test("only open strong fits are recommended, the ones with the least to learn first", () => {
  const far = job({
    gaps: [{ name: "Go", asks: "1+ year", has: null, required: true, learn: true }],
  });
  const near = job({
    gaps: [{ name: "Go", asks: "1+ year", has: null, required: false, learn: true }],
  });
  const others = [
    job({ fit: "try" }),
    job({ status: "applied" }),
    job({ status: "no" }),
    job({ closedAt: "2027-01-05T00:00:00.000Z" }),
  ];
  expect(recommended([far, ...others, near])).toEqual([near, far]);
});
