// The server saves moments. Here they become the time on the clock of this device.

const CLOCK = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const midnight = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();

const dayText = (at: Date, now: Date) =>
  at.toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    ...(at.getFullYear() !== now.getFullYear() && { year: "numeric" }),
  });

/** Such as "2027-01-01", when only the day is known. */
const isDay = (moment: string) => moment.length === 10;

/** Short, for inside a sentence: "today 21:04", "yesterday 21:04", "Mon 09:00" in the days ahead, "Jan 1, 21:04". */
export function timeText(iso: string, now = new Date()): string {
  if (isDay(iso)) return dayTitle(iso, now);
  const at = new Date(iso);
  const clock = CLOCK.format(at);
  // A day is not always 24 hours long, so this rounds.
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  if (days === 0) return `today ${clock}`;
  if (days === -1) return `yesterday ${clock}`;
  if (days === 1) return `tomorrow ${clock}`;
  if (days > 1 && days < 7) return `${at.toLocaleDateString("en", { weekday: "short" })} ${clock}`;
  return `${dayText(at, now)}, ${clock}`;
}

/** The same for the start of a line. */
export const timeTitle = (iso: string) => {
  const text = timeText(iso);
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** The day of a moment on this device, such as "2027-01-01". */
export const dayKey = (iso: string) => {
  if (isDay(iso)) return iso;
  const at = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
};

/** "Today", "Yesterday" or "Dec 30". */
export function dayTitle(key: string, now = new Date()): string {
  const at = new Date(`${key}T00:00`);
  const days = Math.round((at.getTime() - midnight(now)) / 86_400_000);
  return days === 0 ? "Today" : days === -1 ? "Yesterday" : dayText(at, now);
}

/** "Dec 30 to Jan 2", or the day alone when it is one. */
export function spanText({ from, to }: { from: string; to: string }, now = new Date()): string {
  if (from === to) return dayTitle(from, now);
  return `${dayText(new Date(`${from}T00:00`), now)} to ${dayText(new Date(`${to}T00:00`), now)}`;
}
