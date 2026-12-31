import { expect, test } from "bun:test";
import { gapsOf, jobKey, payOf, recommended, type Vacancy } from "../shared/jobs.ts";
import { nextRun, whenText } from "../shared/schedule.ts";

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
  skills: [],
  fit: "strong",
  why: "It asks for C#.",
  gaps: [],
  checked: true,
  status: "new",
  note: null,
  foundAt: "2027-01-04T00:00:00.000Z",
  closedAt: null,
  ...more,
});

test("the next run is on the user's clock, and never now", () => {
  const monday = { days: [1], time: "07:00" };
  const next = (from: string, zone = "Asia/Jakarta") => nextRun(monday, zone, new Date(from));
  // 07:00 in Jakarta is midnight in UTC.
  expect(next("2027-01-01T00:00:00Z")).toBe("2027-01-04T00:00:00.000Z");
  expect(next("2027-01-03T23:59:59Z")).toBe("2027-01-04T00:00:00.000Z");
  expect(next("2027-01-04T00:00:00Z")).toBe("2027-01-11T00:00:00.000Z");
  // Clocks in Berlin go forward on the last Sunday of March.
  expect(next("2027-03-23T00:00:00Z", "Europe/Berlin")).toBe("2027-03-29T05:00:00.000Z");
  expect(whenText(monday)).toBe("Every Monday at 07:00");
  expect(whenText({ days: [1, 2, 3, 4, 5], time: "18:30" })).toBe("Every workday at 18:30");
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
  const plus = (name: string) => ({ name, required: false, learn: true });
  const must = (name: string) => ({ name, required: true, learn: true });
  const jobs = [
    job({ gaps: [must("Japanese N2"), plus("AWS")] }),
    job({ gaps: [plus("aws"), plus("AWS")] }),
    job({ gaps: [plus("AWS")] }),
    job({ gaps: [must("Rust")], status: "no" }),
    job({ gaps: [must("Rust")], closedAt: "2027-01-05T00:00:00.000Z" }),
  ];
  expect(gapsOf(jobs)).toEqual([
    { name: "Japanese N2", jobs: 1, required: 1, learn: true },
    { name: "AWS", jobs: 3, required: 0, learn: true },
  ]);
});

test("only open strong fits are recommended, the ones with the least to learn first", () => {
  const far = job({ gaps: [{ name: "Go", required: true, learn: true }] });
  const near = job({ gaps: [{ name: "Go", required: false, learn: true }] });
  const others = [
    job({ fit: "try" }),
    job({ status: "applied" }),
    job({ status: "no" }),
    job({ closedAt: "2027-01-05T00:00:00.000Z" }),
  ];
  expect(recommended([far, ...others, near])).toEqual([near, far]);
});
