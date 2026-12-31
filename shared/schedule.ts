import { z } from "zod";

export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const LONG_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const WhenInput = z.object({
  /** 1 is Monday and 7 is Sunday. */
  days: z.array(z.number().int().min(1).max(7)).min(1).max(7).describe("1 is Monday, 7 is Sunday"),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .describe("On the user's clock, such as 07:00"),
});
export type When = z.infer<typeof WhenInput>;

/** Research that starts by itself. Each run is a worker. */
export type Schedule = When & {
  id: string;
  spaceId: string;
  title: string;
  brief: string;
  skill: string | null;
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

/** The first moment after `from` that fits, also across a change to summer time. */
export function nextRun({ days, time }: When, zone: string, from: Date): string {
  const now = Temporal.Instant.from(from.toISOString());
  const today = now.toZonedDateTimeISO(zone).toPlainDate();
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = today.add({ days: ahead });
    if (!days.includes(day.dayOfWeek)) continue;
    const at = day.toZonedDateTime({ timeZone: zone, plainTime: time }).toInstant();
    if (Temporal.Instant.compare(at, now) > 0) return new Date(at.epochMilliseconds).toISOString();
  }
  throw new Error("A schedule needs at least one day.");
}

export function whenText({ days, time }: When): string {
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
