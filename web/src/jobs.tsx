import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { BriefcaseIcon } from "@phosphor-icons/react/dist/csr/Briefcase";
import { PathIcon } from "@phosphor-icons/react/dist/csr/Path";
import { useState } from "react";
import {
  FIT_TEXT,
  type Fit,
  type Gap,
  gapsOf,
  gapText,
  lacksNumbers,
  isOpen,
  JOB_STATUS_TEXT,
  JOB_STATUSES,
  type JobStatus,
  type Pay,
  payOf,
  recommended,
  type Vacancy,
  yearly,
} from "../../shared/jobs.ts";
import type { Schedule } from "../../shared/schedule.ts";
import type { Subject, Worker } from "../../shared/types.ts";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { ChoiceChip, ChoiceChips } from "@/components/ui/choice-chips";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { KeyValue, KeyValueList } from "@/components/ui/key-value-list";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { type SortableColumn, SortableTable } from "@/components/ui/sortable-table";
import { type ScheduleActions, Schedules } from "./schedules.tsx";
import { AskAboutButton, AskAboutFrom } from "./subjects.tsx";
import { timeTitle } from "./time.ts";

const TONE: Record<Fit, BadgeTone> = { strong: "success", try: "warning", no: "neutral" };
const REMOTE = { office: "Office", hybrid: "Hybrid", remote: "Remote" };

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(amount);
const payText = ({ min, max, currency, per }: Pay) =>
  `${[min, max].flatMap((n) => (n ? [money(n, currency)] : [])).join(" to ")} a ${per}`;
const whereText = (job: Vacancy) =>
  [job.place, job.remote && REMOTE[job.remote]].filter(Boolean).join(" · ");
const share = (n: number, of: number) => `${n} of ${of} ${of === 1 ? "job" : "jobs"}`;

/** Each job is in exactly one of these, so the numbers add up. */
const PLACES = {
  new: "New",
  interested: "Interested",
  applied: "Applied",
  unfit: "Not a fit",
  no: "Not for me",
  closed: "Closed",
} as const;
type Place = keyof typeof PLACES;
export const placeOf = (job: Vacancy): Place =>
  job.status === "no" || job.status === "applied"
    ? job.status
    : !isOpen(job)
      ? "closed"
      : job.status === "new" && job.fit === "no"
        ? "unfit"
        : job.status;

export const jobSubject = (job: Vacancy): Subject => ({
  kind: "job",
  title: `${job.title}, ${job.company}`.slice(0, 200),
  sourceId: null,
  picture: null,
  text: [
    `id ${job.id}`,
    job.url,
    whereText(job),
    job.pay && payText(job.pay),
    job.language,
    `${FIT_TEXT[job.fit]}: ${job.why}`,
    job.experience && `Experience: ${job.experience}`,
    `Asks for: ${job.skills.join(", ")}`,
    `Missing: ${job.gaps.map(gapText).join("; ") || "nothing"}`,
    `Now: ${JOB_STATUS_TEXT[job.status]}`,
  ]
    .filter(Boolean)
    .join("\n"),
});

type Decide = (job: Vacancy, status: JobStatus, note: string | null) => void;

export function JobsPanel({
  jobs,
  schedules,
  workers,
  answering,
  open,
  onOpenChange,
  onDecide,
  onSetUp,
  onLearn,
  ...actions
}: ScheduleActions & {
  jobs: Vacancy[];
  schedules: Schedule[];
  workers: Worker[];
  answering: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDecide: Decide;
  /** Both write into the prompt box. The user sends it. */
  onSetUp: () => void;
  onLearn: (gap: Gap) => void;
}) {
  const [reading, setReading] = useState<string | null>(null);
  const job = jobs.find((j) => j.id === reading);
  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent defaultWidth={960} maxWidth={1280} resizable>
          <SheetHeader>
            <SheetTitle>Jobs</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <div className="@container flex flex-col gap-8 pb-8">
              {!schedules.length && !jobs.length ? (
                <EmptyState
                  variant="first-use"
                  icon={<BriefcaseIcon size={20} />}
                  heading="No jobs yet"
                  description="Tell the agent what work you want. It looks again every week, and compares each job with what you can do."
                >
                  <Button variant="primary" onClick={onSetUp}>
                    Find jobs for me
                  </Button>
                </EmptyState>
              ) : (
                <>
                  <Schedules
                    schedules={schedules}
                    workers={workers}
                    answering={answering}
                    {...actions}
                  />
                  {!schedules.length && (
                    <Button className="self-start" onClick={onSetUp}>
                      Look again every week
                    </Button>
                  )}
                  {jobs.length ? (
                    <Found jobs={jobs} onRead={setReading} onLearn={onLearn} />
                  ) : (
                    <Callout tone="note">
                      Nothing is here yet. The first run puts its jobs here.
                    </Callout>
                  )}
                </>
              )}
            </div>
          </SheetBody>
        </SheetContent>
      </Sheet>
      <AskAboutFrom
        onLeave={() => {
          setReading(null);
          onOpenChange(false);
        }}
      >
        <Sheet open={!!job} onOpenChange={(isOpened) => !isOpened && setReading(null)}>
          <SheetContent defaultWidth={520} maxWidth={800} resizable>
            <SheetHeader>
              <SheetTitle>{job?.title}</SheetTitle>
            </SheetHeader>
            <SheetBody>{job && <Details key={job.id} job={job} onDecide={onDecide} />}</SheetBody>
          </SheetContent>
        </Sheet>
      </AskAboutFrom>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <h3 className="text-[17px] font-medium">{title}</h3>
      {children}
    </section>
  );
}

const MOST_GAPS = 5;
const MOST_ASKS = 3;

function Found({
  jobs,
  onRead,
  onLearn,
}: {
  jobs: Vacancy[];
  onRead: (id: string) => void;
  onLearn: (gap: Gap) => void;
}) {
  const [place, setPlace] = useState<Place>("new");
  const [gap, setGap] = useState<string | null>(null);
  const [allGaps, setAllGaps] = useState(false);
  const best = recommended(jobs);
  const gaps = gapsOf(jobs);
  const counted = jobs.filter((j) => isOpen(j) && j.status !== "no").length;
  const places = Object.keys(PLACES) as Place[];
  const count = (p: Place) => jobs.filter((j) => placeOf(j) === p).length;
  const shown = gap
    ? jobs.filter(
        (j) =>
          isOpen(j) &&
          j.status !== "no" &&
          j.gaps.some((g) => g.name.toLowerCase() === gap.toLowerCase()),
      )
    : jobs.filter((j) => placeOf(j) === place);
  return (
    <>
      <Section title="Recommended">
        {best.length ? (
          <ul className="grid grid-cols-1 gap-3 @2xl:grid-cols-3">
            {best.map((job) => (
              <li key={job.id} className="flex">
                <JobCard job={job} onRead={onRead} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] leading-6 text-fg-2">
            No open job fits you fully right now. Look at the ones that are worth a try, or at your
            gaps.
          </p>
        )}
      </Section>
      <div className="grid grid-cols-1 gap-8 @2xl:grid-cols-2">
        <Section title="Your gaps">
          {!!gaps.length && (
            <p className="-mt-1 text-[15px] leading-6">{`What ${counted === 1 ? "one open job asks" : `${counted} open jobs ask`} for and you lack.`}</p>
          )}
          {gaps.length ? (
            <ul className="flex flex-col gap-4">
              {gaps.slice(0, allGaps ? undefined : MOST_GAPS).map((g) => (
                <li
                  key={g.name}
                  className="flex items-end gap-x-3 gap-y-2 max-sm:flex-col max-sm:items-stretch"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <p className="text-[15px] leading-5 break-words">{g.name}</p>
                    <ProgressBar
                      aria-label={g.name}
                      value={g.jobs}
                      max={counted}
                      getAriaValueText={() => share(g.jobs, counted)}
                    />
                    <p className="text-[14px] leading-5 text-fg-2">
                      {[
                        g.required && `Required in ${g.required}`,
                        g.jobs > g.required && `a plus in ${g.jobs - g.required}`,
                      ]
                        .filter(Boolean)
                        .join(", ")
                        .replace(/^a/, "A")}
                    </p>
                    {!!g.asks.length && (
                      <p className="text-[14px] leading-5 break-words">
                        {`They ask: ${g.asks.slice(0, MOST_ASKS).join("; ")}${g.asks.length > MOST_ASKS ? `, and ${g.asks.length - MOST_ASKS} more` : ""}`}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      aria-label={`Jobs that ask for ${g.name}`}
                      onClick={() => {
                        setGap(g.name);
                        document
                          .querySelector("[data-all-jobs]")
                          ?.scrollIntoView({ block: "start", behavior: "smooth" });
                      }}
                    >
                      See jobs
                    </Button>
                    {g.learn && (
                      <Button size="sm" aria-label={`Learn ${g.name}`} onClick={() => onLearn(g)}>
                        Learn this
                      </Button>
                    )}
                  </div>
                </li>
              ))}
              {!allGaps && gaps.length > MOST_GAPS && (
                <li>
                  <Button size="sm" onClick={() => setAllGaps(true)}>
                    {`Show all ${gaps.length}`}
                  </Button>
                </li>
              )}
            </ul>
          ) : (
            <p className="text-[15px] leading-6 text-fg-2">
              The open jobs ask for nothing you lack.
            </p>
          )}
        </Section>
        <Section title="Pay">
          <PayNow jobs={jobs} />
        </Section>
      </div>
      <section
        data-all-jobs
        aria-label="All jobs"
        className="flex min-w-0 scroll-mt-4 flex-col gap-4"
      >
        <h3 className="text-[17px] font-medium">All jobs</h3>
        {gap ? (
          <Button className="self-start" onClick={() => setGap(null)}>
            {`Only jobs that ask for ${gap}. Show all again`}
          </Button>
        ) : (
          <ChoiceChips
            multiple={false}
            clearable={false}
            aria-label="Which jobs"
            value={[place]}
            // One of them is always picked.
            onValueChange={([next]) => next && setPlace(next as Place)}
          >
            {places
              .filter((p) => p === "new" || p === place || count(p))
              .map((p) => (
                <ChoiceChip key={p} value={p} count={count(p)}>
                  {PLACES[p]}
                </ChoiceChip>
              ))}
          </ChoiceChips>
        )}
        {shown.length ? (
          <>
            <ul className="flex flex-col gap-3 @2xl:hidden">
              {shown
                .toSorted((a, b) => FIT_ORDER[a.fit] - FIT_ORDER[b.fit])
                .map((job) => (
                  <li key={job.id} className="flex">
                    <JobCard job={job} onRead={onRead} />
                  </li>
                ))}
            </ul>
            <div className="hidden @2xl:block">
              <JobTable jobs={shown} onRead={onRead} />
            </div>
          </>
        ) : (
          <p className="text-[15px] text-fg-2">
            {place === "new" ? "You looked at everything." : "No jobs here."}
          </p>
        )}
      </section>
    </>
  );
}

/** An average over a few ads says little, so it says so. */
const FEW_ADS = 5;

function PayNow({ jobs }: { jobs: Vacancy[] }) {
  const totals = payOf(jobs);
  if (!totals.length)
    return <p className="text-[15px] leading-6 text-fg-2">No ad says what it pays.</p>;
  return (
    <ul className="flex flex-col gap-5">
      {totals.map(({ currency, average, low, high, ads }) => (
        <li key={currency} className="flex flex-col gap-1">
          <p className="text-[28px] leading-9 font-medium tabular-nums">
            {money(average, currency)}
          </p>
          <p className="text-[15px] leading-6">
            {`${ads === 1 ? "A year, from one ad" : `A year on average, from ${ads} ads`} that ${ads === 1 ? "names" : "name"} pay. You have ${jobs.length} jobs here.`}
          </p>
          <p className="text-[14px] leading-5 text-fg-2">
            {ads < FEW_ADS
              ? "These are too few ads to rely on."
              : `The middle half pays ${money(low, currency)} to ${money(high, currency)}.`}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Marks({ job }: { job: Vacancy }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Badge tone={TONE[job.fit]}>{FIT_TEXT[job.fit]}</Badge>
      {job.status !== "new" && <Badge tone="info">{JOB_STATUS_TEXT[job.status]}</Badge>}
      {!isOpen(job) && <Badge tone="danger">Closed</Badge>}
      {!job.checked && <Badge variant="outline">Not checked</Badge>}
    </span>
  );
}

function JobCard({ job, onRead }: { job: Vacancy; onRead: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onRead(job.id)}
      className="flex w-full min-w-0 flex-col gap-2 rounded-xl border border-line-2 bg-raised p-4 text-left outline-none hover:bg-hover focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
    >
      <Marks job={job} />
      <span className="text-[16px] leading-5 font-medium break-words">{job.title}</span>
      <span className="text-[14px] leading-5 break-words text-fg-2">
        {[job.company, whereText(job)].filter(Boolean).join(" · ")}
      </span>
      <span className="text-[15px] leading-5">{job.why}</span>
      <span className="mt-auto pt-1 text-[14px] leading-5 text-fg-2">
        {job.pay ? payText(job.pay) : "The ad names no pay"}
      </span>
    </button>
  );
}

const FIT_ORDER: Record<Fit, number> = { strong: 0, try: 1, no: 2 };

const FACTS: SortableColumn<Vacancy>[] = [
  {
    key: "fit",
    header: "Fit",
    width: 130,
    sortValue: (job) => FIT_ORDER[job.fit],
    cell: (job) => <Marks job={job} />,
  },
  {
    key: "place",
    header: "Where",
    width: "18%",
    cell: (job) => <span className="whitespace-normal">{whereText(job)}</span>,
  },
  {
    key: "pay",
    header: "Pay",
    width: "18%",
    firstDirection: "desc",
    sortValue: (job) => job.pay && yearly(job.pay),
    cell: (job) => (
      <span className="whitespace-normal">{job.pay ? payText(job.pay) : "Not named"}</span>
    ),
  },
  {
    key: "gaps",
    header: "Gaps",
    sortValue: (job) => job.gaps.filter((g) => g.required).length,
    cell: (job) => (
      <span className="whitespace-normal">{job.gaps.map(gapText).join("; ") || "None"}</span>
    ),
  },
];

const titleColumn = (onRead: (id: string) => void): SortableColumn<Vacancy> => ({
  key: "title",
  header: "Job",
  width: "36%",
  cell: (job) => (
    <button
      type="button"
      onClick={() => onRead(job.id)}
      className="flex w-full flex-col rounded-md text-left whitespace-normal outline-none hover:underline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-fg-3 focus-visible:outline-solid"
    >
      <span className="font-medium">{job.title}</span>
      <span className="text-fg-2">{job.company}</span>
    </button>
  ),
});

function JobTable({ jobs, onRead }: { jobs: Vacancy[]; onRead: (id: string) => void }) {
  const columns: SortableColumn<Vacancy>[] = [titleColumn(onRead), ...FACTS];
  return (
    <SortableTable
      caption="Jobs"
      className="[&_td]:h-auto! [&_td]:py-3! [&_td]:align-top [&_td]:text-[15px]! [&_td]:leading-5 [&_th]:h-auto! [&_th]:py-2! [&_th]:text-[15px]!"
      minWidth={760}
      rows={jobs}
      getRowId={(job) => job.id}
      defaultSort={{ column: "fit", direction: "asc" }}
      columns={columns}
    />
  );
}

function Details({ job, onDecide }: { job: Vacancy; onDecide: Decide }) {
  const [note, setNote] = useState(job.note ?? "");
  const saved = (job.note ?? "") === note.trim();
  return (
    <div className="flex flex-col gap-6 pb-8">
      <div className="flex flex-col gap-3">
        <Marks job={job} />
        <p className="text-[15px] leading-6">{job.why}</p>
        {!job.checked && (
          <Callout tone="note">
            Co-Bench could not find this job on its page. Open the ad before you count on it.
          </Callout>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            trailingIcon={<ArrowSquareOutIcon size={16} />}
            render={
              <a
                aria-label="Open the ad"
                href={job.url}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            Open the ad
          </Button>
          <AskAboutButton subjects={[jobSubject(job)]} />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <ChoiceChips
          multiple={false}
          clearable={false}
          aria-label="What you decided"
          value={[job.status]}
          onValueChange={([next]) =>
            next && onDecide(job, next as JobStatus, next === "no" ? note.trim() || null : null)
          }
        >
          {JOB_STATUSES.map((s) => (
            <ChoiceChip key={s} value={s}>
              {JOB_STATUS_TEXT[s]}
            </ChoiceChip>
          ))}
        </ChoiceChips>
        {job.status === "no" && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onDecide(job, "no", note.trim() || null);
            }}
          >
            <Input
              size="lg"
              aria-label="Why not?"
              placeholder="Why not? The next search learns from it."
              maxLength={300}
              value={note}
              onValueChange={setNote}
            />
            <Button type="submit" disabled={saved}>
              {saved && note ? "Saved" : "Save"}
            </Button>
          </form>
        )}
      </div>
      {!!job.gaps.length && (
        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-[15px] font-medium">
            <PathIcon size={16} />
            What you lack for it
          </h3>
          <ul className="flex flex-col">
            {job.gaps.map((g) => (
              <li
                key={g.name}
                className="flex flex-col gap-1 border-b border-line py-3 first:pt-1 last:border-0"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 text-[15px] leading-6 font-medium break-words">
                    {g.asks || g.name}
                  </span>
                  <Badge size="lg" tone={g.required ? "warning" : "neutral"} className="shrink-0">
                    {g.required ? "Required" : "A plus"}
                  </Badge>
                </span>
                <span className="text-[14px] leading-5 break-words text-fg-2">
                  {[
                    g.asks && g.name,
                    g.has ? `You have: ${g.has}` : "You did not say that you have this",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
          {lacksNumbers(job) && (
            <p className="text-[14px] leading-5 text-fg-2">
              This one was saved without the exact numbers. The next run opens the ad again and adds
              them.
            </p>
          )}
        </section>
      )}
      <KeyValueList className="[&_dd]:text-[15px] [&_dt]:text-[15px] [&_dt]:text-fg-2!">
        <KeyValue label="Company">{job.company}</KeyValue>
        <KeyValue label="Where">{whereText(job) || "The ad does not say"}</KeyValue>
        <KeyValue label="Pay">{job.pay ? payText(job.pay) : "The ad does not say"}</KeyValue>
        <KeyValue label="Language">{job.language ?? "The ad does not say"}</KeyValue>
        <KeyValue label="Visa">
          {job.visa === null ? "The ad does not say" : job.visa ? "They help with it" : "No help"}
        </KeyValue>
        <KeyValue label="Experience" truncate="none">
          {job.experience ?? "The ad does not say"}
        </KeyValue>
        <KeyValue label="Asks for" truncate="none">
          {job.skills.join(", ") || "The ad does not say"}
        </KeyValue>
        <KeyValue label="Found">{timeTitle(job.foundAt)}</KeyValue>
      </KeyValueList>
    </div>
  );
}
