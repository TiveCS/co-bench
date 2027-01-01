import { z } from "zod";

export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const LONG_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** 1 is Monday and 7 is Sunday. */
const Days = z.array(z.number().int().min(1).max(7)).min(1).max(7);
/** A day that a shorter month does not have means its last day. */
const MonthDay = z.number().int().min(1).max(31);
const Day = z.iso.date();
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const WhenInput = z.discriminatedUnion("every", [
  z.object({ every: z.literal("week"), days: Days, time: Time }),
  z.object({ every: z.literal("month"), day: MonthDay, time: Time }),
  z.object({ every: z.literal("once"), date: Day, time: Time }),
]);
export type When = z.infer<typeof WhenInput>;

/** The same for the agent, in the flat form that every model fills in well. */
export const AgentWhen = {
  days: Days.optional().describe("For some days of each week. 1 is Monday, 7 is Sunday"),
  dayOfMonth: MonthDay.optional().describe("For once a month, in place of days"),
  date: Day.optional().describe("For one time only, in place of days, such as 2027-03-31"),
  time: Time.describe("On the user's clock, such as 07:00"),
};
export function toWhen(input: z.infer<z.ZodObject<typeof AgentWhen>>): When {
  const { days, dayOfMonth: day, date, time } = input;
  const given: When[] = [
    ...(days ? [{ every: "week" as const, days, time }] : []),
    ...(day ? [{ every: "month" as const, day, time }] : []),
    ...(date ? [{ every: "once" as const, date, time }] : []),
  ];
  if (given.length !== 1) throw new Error("Give one of days, dayOfMonth or date.");
  return given[0]!;
}

export const MAX_TITLE = 80;
export const MAX_BRIEF = 8000;

/** What the user sets in the form. */
export const ScheduleInput = z.object({
  /** Left empty, it is named after what it does. */
  title: z.string().trim().max(MAX_TITLE),
  brief: z.string().trim().min(1).max(MAX_BRIEF),
  when: WhenInput,
  background: z.boolean(),
});
export type ScheduleInput = z.infer<typeof ScheduleInput>;

export const titleFor = ({ title, brief }: Pick<ScheduleInput, "title" | "brief">) => {
  const line = brief.trim().split("\n")[0]!;
  return title || (line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line);
};

/** Something the agent does by itself at a set time, once or again and again. */
export type Schedule = {
  id: string;
  spaceId: string;
  title: string;
  /** What the agent is asked each time. */
  brief: string;
  skill: string | null;
  when: When;
  /** True hands it to a worker. Otherwise the agent answers in the conversation, like any other prompt. */
  background: boolean;
  /** The time zone the time is meant in. */
  zone: string;
  paused: boolean;
  /** Null while paused. */
  nextAt: string | null;
  /** Why the run that is due has not started. */
  waits: string | null;
  lastAt: string | null;
};

export const isZone = (zone: string) => {
  try {
    return !!Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    return false;
  }
};

/** The days to try, the nearest first. */
function candidates(when: When, today: Temporal.PlainDate): Temporal.PlainDate[] {
  if (when.every === "once") return [Temporal.PlainDate.from(when.date)];
  // Temporal turns the 31st of a shorter month into its last day.
  if (when.every === "month")
    return [0, 1].map((ahead) =>
      today.toPlainYearMonth().add({ months: ahead }).toPlainDate({ day: when.day }),
    );
  return Array.from({ length: 8 }, (_, ahead) => today.add({ days: ahead })).filter((day) =>
    when.days.includes(day.dayOfWeek),
  );
}

/** The first moment after `from` that fits, also across a change to summer time. Null when that time has passed for good. */
export function nextRun(when: When, zone: string, from: Date): string | null {
  const now = Temporal.Instant.from(from.toISOString());
  const today = now.toZonedDateTimeISO(zone).toPlainDate();
  for (const day of candidates(when, today)) {
    const at = day.toZonedDateTime({ timeZone: zone, plainTime: when.time }).toInstant();
    if (Temporal.Instant.compare(at, now) > 0) return new Date(at.epochMilliseconds).toISOString();
  }
  return null;
}

const ordinal = (n: number) => {
  const end = { one: "st", two: "nd", few: "rd" } as Record<string, string>;
  return `${n}${end[new Intl.PluralRules("en", { type: "ordinal" }).select(n)] ?? "th"}`;
};

export function whenText(when: When): string {
  const { time } = when;
  if (when.every === "once") {
    const day = Temporal.PlainDate.from(when.date).toLocaleString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `Once, ${day} at ${time}`;
  }
  if (when.every === "month")
    return when.day > 28
      ? `Every month on the ${ordinal(when.day)}, or the last day, at ${time}`
      : `Every month on the ${ordinal(when.day)} at ${time}`;
  const { days } = when;
  const which =
    days.length === 7
      ? "Every day"
      : days.join() === "1,2,3,4,5"
        ? "Every workday"
        : days.length === 1
          ? `Every ${LONG_NAMES[days[0]! - 1]}`
          : `Every ${days.map((d) => DAY_NAMES[d - 1]).join(", ")}`;
  return `${which} at ${time}`;
}
