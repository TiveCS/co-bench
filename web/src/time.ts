// The server saves moments. Here they become the time on the clock of this device.

const CLOCK = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const midnight = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();

/** Short, for inside a sentence: "today 21:04", "yesterday 21:04", "Mon 09:00" in the days ahead, "Jan 1, 21:04". */
export function timeText(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const clock = CLOCK.format(at);
  // A day is not always 24 hours long, so this rounds.
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  if (days === 0) return `today ${clock}`;
  if (days === -1) return `yesterday ${clock}`;
  if (days === 1) return `tomorrow ${clock}`;
  if (days > 1 && days < 7) return `${at.toLocaleDateString("en", { weekday: "short" })} ${clock}`;
  const day = at.toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    ...(at.getFullYear() !== now.getFullYear() && { year: "numeric" }),
  });
  return `${day}, ${clock}`;
}

/** The same for the start of a line. */
export const timeTitle = (iso: string) => {
  const text = timeText(iso);
  return text.charAt(0).toUpperCase() + text.slice(1);
};
