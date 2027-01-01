import { z } from "zod";

export const FITS = ["strong", "try", "no"] as const;
export type Fit = (typeof FITS)[number];
export const FIT_TEXT: Record<Fit, string> = {
  strong: "Strong fit",
  try: "Worth a try",
  no: "Not a fit",
};

/** The skill that finds them. */
export const JOB_RESEARCH = "job-research";

/** Where the user is with a vacancy. Only the user decides this. */
export const JOB_STATUSES = ["new", "interested", "applied", "no"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_TEXT: Record<JobStatus, string> = {
  new: "New",
  interested: "Interested",
  applied: "Applied",
  no: "Not for me",
};

/** Exactly what the ad says. What it is worth in a year is worked out from it. */
const PayInput = z
  .object({
    min: z.number().positive(),
    max: z.number().positive().nullable().describe("Null when the ad gives one number"),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .describe("Such as JPY"),
    per: z.enum(["year", "month", "hour"]),
  })
  .refine((p) => p.max === null || p.max >= p.min, "max is lower than min");
export type Pay = z.infer<typeof PayInput>;

export const JobInput = z.object({
  url: z
    .url({ protocol: /^https?$/ })
    .describe("The page of this one vacancy, best on the company's own site"),
  title: z.string().trim().min(1).max(160),
  company: z.string().trim().min(1).max(100),
  place: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .describe("City or country, null when the ad does not say"),
  remote: z.enum(["office", "hybrid", "remote"]).nullable(),
  pay: PayInput.nullable().describe("Only what the ad itself says. Null when it says nothing"),
  language: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .describe('Such as "Japanese N2" or "No Japanese needed"'),
  visa: z
    .boolean()
    .nullable()
    .describe("Whether they sponsor one or hire from abroad. Null when unclear"),
  experience: z
    .string()
    .trim()
    .max(160)
    .nullable()
    .describe(
      'What the ad says about years and level, with its numbers, such as "5+ years of backend, 2+ with AWS". Null when it says nothing',
    ),
  skills: z.array(z.string().trim().min(1).max(40)).max(12),
  fit: z.enum(FITS),
  why: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe("One sentence: why it does or does not fit this user"),
  gaps: z
    .array(
      z.object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(40)
          .describe('Reuse the exact name list_jobs shows, such as "AWS"'),
        asks: z
          .string()
          .trim()
          .min(1)
          .max(160)
          .describe(
            'How much this ad asks, with its number or level, such as "5+ years of backend" or "Business level, TOEIC 800". When it gives none, its own words',
          ),
        has: z
          .string()
          .trim()
          .max(160)
          .nullable()
          .describe(
            'What the user has of it, as far as they told, such as "about 3 years". Null when they told nothing',
          ),
        required: z.boolean().describe("False when the ad calls it a plus or nice to have"),
        learn: z
          .boolean()
          .describe("False for what no study gives, such as years of work or a residence permit"),
      }),
    )
    .max(8)
    .describe("What the ad asks for and the user does not have"),
});
export type JobInput = z.infer<typeof JobInput>;

export type Vacancy = JobInput & {
  id: string;
  /** Whether Co-Bench itself opened the page and found this job on it. */
  checked: boolean;
  status: JobStatus;
  /** Why the user does not want it. */
  note: string | null;
  foundAt: string;
  /** Set once the ad is gone. */
  closedAt: string | null;
};

/** The same ad can be reached through many addresses. */
export function jobKey(address: string): string {
  const url = new URL(address);
  // Taken first, because removing one while going through them skips the next.
  const names = [...url.searchParams.keys()];
  for (const name of names)
    if (/^(utm_|ref$|source$|src$|gh_src$|fbclid$|gclid$)/i.test(name))
      url.searchParams.delete(name);
  url.searchParams.sort();
  return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}${url.search}`;
}

export const isOpen = (job: Vacancy) => job.closedAt === null;
export const mustLearn = (job: Pick<Vacancy, "gaps">) => job.gaps.filter((g) => g.required).length;

/** The best ones to apply to now. A closed one, or one the user decided on, is not among them. */
export const recommended = (jobs: Vacancy[], most = 3) =>
  jobs
    .filter(
      (j) => isOpen(j) && j.fit === "strong" && (j.status === "new" || j.status === "interested"),
    )
    .toSorted(
      (a, b) =>
        mustLearn(a) - mustLearn(b) ||
        Number(b.checked) - Number(a.checked) ||
        b.foundAt.localeCompare(a.foundAt),
    )
    .slice(0, most);

export type Gap = {
  name: string;
  jobs: number;
  required: number;
  learn: boolean;
  /** What those ads ask in their own words, each once. */
  asks: string[];
};

/** One line that says how much is asked, such as "Years of work: 5+ years of backend". */
export const gapText = ({ name, asks, required }: JobInput["gaps"][number]) =>
  `${name}${asks ? `: ${asks}` : ""}${required ? "" : " (a plus)"}`;

/** Saved before Co-Bench kept what an ad asks exactly. */
export const lacksNumbers = (job: Pick<Vacancy, "gaps">) => job.gaps.some((g) => !g.asks);

/** What open vacancies ask for that the user lacks, the one that stands in the way most often first. */
export function gapsOf(jobs: Vacancy[]): Gap[] {
  const found = new Map<string, Gap>();
  for (const job of jobs.filter((j) => isOpen(j) && j.status !== "no")) {
    const own = new Map<string, JobInput["gaps"][number]>();
    for (const gap of job.gaps) {
      const key = gap.name.toLowerCase();
      own.set(key, { ...gap, required: gap.required || !!own.get(key)?.required });
    }
    for (const [key, { name, required, learn, asks }] of own) {
      const gap = found.get(key) ?? { name, jobs: 0, required: 0, learn, asks: [] };
      gap.jobs++;
      gap.required += Number(required);
      if (asks && !gap.asks.includes(asks)) gap.asks.push(asks);
      found.set(key, gap);
    }
  }
  return [...found.values()].toSorted((a, b) => b.required - a.required || b.jobs - a.jobs);
}

/** Null for pay by the hour, because the ad does not say how many hours a year has. */
export function yearly({ min, max, per }: Pay): number | null {
  if (per === "hour") return null;
  return ((min + (max ?? min)) / 2) * (per === "month" ? 12 : 1);
}

export type PayTotal = {
  currency: string;
  average: number;
  low: number;
  high: number;
  ads: number;
};

/** Each currency on its own, the one with the most ads first. `low` to `high` holds the middle half. */
export function payOf(jobs: Vacancy[]): PayTotal[] {
  const amounts = Map.groupBy(
    jobs.flatMap((j) => {
      const amount = j.pay && yearly(j.pay);
      return amount ? [{ amount, currency: j.pay!.currency }] : [];
    }),
    (p) => p.currency,
  );
  return [...amounts]
    .map(([currency, found]) => {
      const sorted = found.map((p) => p.amount).toSorted((a, b) => a - b);
      const at = (share: number) => sorted[Math.round((sorted.length - 1) * share)]!;
      return {
        currency,
        average: sorted.reduce((sum, n) => sum + n, 0) / sorted.length,
        low: at(0.25),
        high: at(0.75),
        ads: sorted.length,
      };
    })
    .toSorted((a, b) => b.ads - a.ads);
}
