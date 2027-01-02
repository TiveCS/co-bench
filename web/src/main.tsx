import { isDue } from "../../shared/exercises.ts";
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { AtIcon } from "@phosphor-icons/react/dist/csr/At";
import { BriefcaseIcon } from "@phosphor-icons/react/dist/csr/Briefcase";
import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { ChatsCircleIcon } from "@phosphor-icons/react/dist/csr/ChatsCircle";
import { CompassIcon } from "@phosphor-icons/react/dist/csr/Compass";
import { PathIcon } from "@phosphor-icons/react/dist/csr/Path";
import { TrayIcon } from "@phosphor-icons/react/dist/csr/Tray";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { GaugeIcon } from "@phosphor-icons/react/dist/csr/Gauge";
import { RepeatIcon } from "@phosphor-icons/react/dist/csr/Repeat";
import { ScalesIcon } from "@phosphor-icons/react/dist/csr/Scales";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import { UserCircleIcon } from "@phosphor-icons/react/dist/csr/UserCircle";
import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  type Account,
  type Added,
  type Choice,
  type GeminiStatus,
  type PlanLimit,
  isGemini,
  type Find,
  KEEP_DELETED_DAYS,
  MAX_SUBJECTS,
  type LoginStatus,
  type ModelOption,
  type SkillList,
  type Source,
  type Space,
  type SpaceView,
  type Step,
  type StorageStatus,
  type Subject,
  type Turn,
  type Waiting,
  type Worker,
} from "../../shared/types.ts";
import { PURPOSE_TEXT, type SpacePurpose } from "../../shared/space-purpose.ts";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Callout } from "@/components/ui/callout";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type PromptAttachment, PromptInput } from "@/components/ui/prompt-input";
import { Suggestion, Suggestions } from "@/components/ui/suggestions";
import { TaskStep, TaskSteps } from "@/components/ui/task-steps";
import { Toaster, ToastProvider, useToast } from "@/components/ui/toast";
import { WorkspaceSwitcher } from "@/components/ui/workspace-switcher";
import { JOB_RESEARCH } from "../../shared/jobs.ts";
import { api, message } from "./api.ts";
import { JobsPanel, placeOf } from "./jobs.tsx";
import { cardElement, type ExercisesPlace, Results } from "./exercises.tsx";
import { applyEdits, type Edit, type NewColumn, type Table } from "../../shared/tables.ts";
import { TablesPanel, type TablesPlace } from "./tables.tsx";
import { PRACTICE_DUE, PracticeNotice, PracticePanel } from "./practice.tsx";
import { RulesPanel } from "./rules.tsx";
import { RepeatsPanel, type ScheduleActions } from "./schedules.tsx";
import { Arrive } from "./arrive.tsx";
import { GrowingMarkdown, Markdown } from "./markdown.tsx";
import { Attachments } from "./attachments.tsx";
import { Cards, type OpenSource } from "./cards.tsx";
import { SpaceMenu } from "./space-menu.tsx";
import { PurposeList } from "./space-purpose.tsx";
import { chapterOf, Chapters, DayStart } from "./chapters.tsx";
import { FromHere, WhereButton } from "./go-to-source.tsx";
import { ModelChoice, useChoice, withGemini } from "./choice.tsx";
import { GeminiSignIn, useSigningIn } from "./gemini-sign-in.tsx";
import { FromDraft, useDraft } from "./draft.ts";
import { KeptTurn, useSettled, useSteady } from "./kept-turn.tsx";
import { Questions, useQuestions } from "./questions.tsx";
import { Queue } from "./queue.tsx";
import { ProfilePanel } from "./profile.tsx";
import {
  AskAbout,
  AskSelection,
  SentSubjects,
  SourcePalette,
  sourceSubject,
  subjectsOf,
  tagOf,
} from "./subjects.tsx";
import { SkillIcon, SkillPalette, SkillsPanel, skillTitle } from "./skills.tsx";
import type { CardOf } from "../../shared/cards.ts";
import { editPlan, type Plan, type PlanEdit, tasksOf } from "../../shared/plans.ts";
import { type PlanActions, PlansPanel, PlanStages, plansText, todayHere } from "./plans.tsx";
import { JudgeYourself, reviewsByTask } from "./review.tsx";
import { FeedbackPanel } from "./feedback.tsx";
import { timeText, timeTitle } from "./time.ts";
import { StuckQuestion } from "./stuck.tsx";
import { AllSpaces } from "./all-spaces.tsx";
import { STEP } from "./steps.ts";
import { StepsTaken } from "./steps-taken.tsx";
import { WorkerDock, WorkerReport, WorkersPanel } from "./workers.tsx";
import { type Adding, useAdding } from "./adding.tsx";
import {
  Library,
  type LibraryView,
  opens,
  SavedCopy,
  SourceCard,
  SourceWindow,
} from "./sources.tsx";
import { Gate } from "./gate.tsx";
import { GoAnywhere, leaveWindows } from "./go-anywhere.tsx";
import { newSpace, placesIn } from "./places.tsx";
import { AnswerFacts, duration, fullUntil, LimitsNow, UsagePanel } from "./usage.tsx";

/** About as much of the conversation as the prompt box covers. */
const UNDER_PROMPT = "35%";
const NO_MODELS: ModelOption[] = [];
const LAST_SPACE = "co-bench:space";
/** The built-in skill that gets to know the user when a space starts. */
const INTERVIEW = "interview";
const canInterview = ({ skills }: SkillList) =>
  skills.some((s) => s.enabled && s.name === INTERVIEW);

/** Panels give the focus back to what opened them, so this waits until they are all gone. */
function focusWhenClosed(box: React.RefObject<HTMLTextAreaElement | null>, tries = 40) {
  setTimeout(() => {
    if (tries && document.querySelector('[role="dialog"]')) focusWhenClosed(box, tries - 1);
    else setTimeout(() => box.current?.focus(), 50);
  }, 50);
}

function App({ onSignOut }: { onSignOut?: () => void }) {
  const [login, setLogin] = useState<LoginStatus | null>(null);
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  const [current, setCurrent] = useState<string | null>(() => localStorage.getItem(LAST_SPACE));
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const [skills, setSkills] = useState<SkillList>({ skills: [], markets: [] });
  const [error, setError] = useState<string | null>(null);
  const models = login?.ok ? login.models : NO_MODELS;
  const [gemini, setGemini] = useState<GeminiStatus | null>(null);
  const checkGemini = useCallback(
    () =>
      api
        .gemini()
        .catch((e): GeminiStatus => ({ state: "failed", reason: message(e) }))
        .then((status) => {
          setGemini(status);
          return status;
        }),
    [],
  );
  useEffect(() => void checkGemini(), [checkGemini]);
  const openId = (spaces?.find((s) => s.id === current) ?? spaces?.[0])?.id;
  const { adopt, choice, choiceFor, pick, standIn, onOther } = useChoice(
    login && models,
    gemini,
    openId,
  );
  const [geminiLimits, setGeminiLimits] = useState<PlanLimit[] | null>(null);
  const checkGeminiLimits = useCallback(
    () => void api.geminiLimits().then(setGeminiLimits, () => setGeminiLimits(null)),
    [],
  );
  const geminiReady = gemini?.state === "ok";
  const usesGemini = isGemini(choice.model);
  useEffect(() => {
    if (geminiReady) checkGeminiLimits();
  }, [geminiReady, usesGemini, checkGeminiLimits]);

  const toast = useToast();
  /** Counts what the user added, so the open library shows it. */
  const [arrived, setArrived] = useState(0);
  const arrive = ({ source, already, missing }: Added) => {
    setArrived((n) => n + 1);
    if (already) toast.add({ title: "Already in your library", description: source.title });
    else if (source.waiting)
      toast.add({
        title: "Saved, without its transcript so far",
        description: `${source.title}. The top of the library shows when it comes.`,
      });
    else if (missing)
      toast.add({ title: "Only the link was saved", description: `${source.title}. ${missing}` });
  };
  const adding = useAdding(arrive);
  /** The name so far of the space being made, or null when none is. */
  const [naming, setNaming] = useState<string | null>(null);

  const [overview, setOverview] = useState(false);
  /** Whether the next space to open shows its library at once. */
  const [openLibrary, setOpenLibrary] = useState(false);
  /** Whether the list that reaches everything is open. */
  const [going, setGoing] = useState(false);
  /** Whether the next space to open puts the cursor in its prompt box. */
  const [toType, setToType] = useState(false);

  const checkLogin = useCallback(() => {
    api.login().then(setLogin, (e) => setLogin({ ok: false, reason: message(e) }));
  }, []);
  const checkStorage = useCallback(() => void api.storage().then(setStorage, () => {}), []);
  /** Runs after each answer, when both may have changed. */
  const checkUsage = useCallback(() => {
    checkLogin();
    checkStorage();
  }, [checkLogin, checkStorage]);
  useEffect(() => {
    checkUsage();
    // Not worth a message: it tries again on the next visit.
    api.setZone().catch(() => {});
    api.spaces().then(
      (found) => {
        adopt(found.map((s) => s.id));
        return setSpaces(found);
      },
      (e) => setError(message(e)),
    );
    api.skills().then(setSkills, (e) => setError(message(e)));
    // Another tab may have added or deleted a space.
    const refresh = () => {
      void api.spaces().then(setSpaces, () => {});
      checkStorage();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [checkUsage, checkStorage, adopt]);

  const select = (id: string) => {
    localStorage.setItem(LAST_SPACE, id);
    setCurrent(id);
  };
  /** From the page with all spaces, which can know a space that this tab has not loaded yet. */
  const visit = async (picked: Space, withLibrary = false) => {
    if (!spaces?.some((s) => s.id === picked.id)) setSpaces(await api.spaces());
    select(picked.id);
    setOpenLibrary(withLibrary);
    setOverview(false);
  };
  const create = async (name: string, purpose: SpacePurpose) => {
    setError(null);
    try {
      const space = await api.createSpace(name, purpose);
      const isNew = !spaces?.some((s) => s.id === space.id);
      // Asked before the space opens, so it never looks empty first.
      // The login may still be loading. The server checks it before anything is sent.
      if (isNew && login?.ok !== false && canInterview(await api.skills()))
        await api
          .ask(space.id, "", [], [], choiceFor(space.id), INTERVIEW)
          .catch((e) => setError(message(e)));
      else if (!isNew)
        toast.add({
          title: `You already have ${space.name}`,
          description: "This is the one you made before.",
        });
      setSpaces(await api.spaces());
      select(space.id);
      setNaming(null);
      setOverview(false);
    } catch (e) {
      setError(message(e));
    }
  };

  const restore = async (space: Space) => {
    setError(null);
    try {
      await api.restoreSpace(space.id);
      setSpaces(await api.spaces());
      select(space.id);
      setNaming(null);
      setOverview(false);
    } catch (e) {
      setError(message(e));
    }
  };
  const remove = async (space: Space) => {
    await api.deleteSpace(space.id);
    setSpaces(await api.spaces());
    toast.add({
      title: "Space deleted",
      description: space.name,
      action: { label: "Undo", onClick: () => void restore(space) },
    });
  };

  const space = spaces?.find((s) => s.id === openId);
  const notices = (
    <Notices
      login={login}
      storage={storage}
      error={error}
      onRetry={() => {
        setLogin(null);
        checkLogin();
      }}
    />
  );
  const goTo = (picked: Space) => {
    setGoing(false);
    setNaming(null);
    setToType(true);
    void visit(picked);
  };
  const goFromHere = spaces && (
    <GoAnywhere
      spaces={spaces}
      groups={[{ heading: "Go to", items: [newSpace(() => setNaming(""))] }]}
      open={going}
      onOpenChange={setGoing}
      onSpace={goTo}
    />
  );
  if (!spaces) return <div className="mx-auto max-w-[680px] p-4">{notices}</div>;
  if (space && naming === null && overview)
    return (
      <>
        <AllSpaces
          onOpen={(picked) => void visit(picked)}
          onLibrary={(picked) => void visit(picked, true)}
          onCreate={() => setNaming("")}
          onBack={() => setOverview(false)}
        />
        {goFromHere}
      </>
    );
  if (!space || naming !== null)
    return (
      <div className="flex h-dvh flex-col bg-page">
        <NewSpace
          notices={notices}
          firstName={naming ?? ""}
          onCancel={space && (() => setNaming(null))}
          onCreate={create}
          onRestore={(gone) => void restore(gone)}
        />
        {goFromHere}
      </div>
    );
  return (
    <SpaceScreen
      key={space.id}
      space={space}
      spaces={spaces}
      notices={notices}
      account={login?.ok ? login.account : null}
      models={models}
      choice={choice}
      onPick={pick}
      gemini={gemini}
      onCheckGemini={checkGemini}
      onGemini={setGemini}
      geminiLimits={geminiReady ? geminiLimits : null}
      onCheckGeminiLimits={checkGeminiLimits}
      onStandIn={standIn}
      onOther={onOther}
      skills={skills}
      onSkillsChange={setSkills}
      onUsageChange={checkUsage}
      adding={adding(space.id)}
      arrived={arrived}
      onLink={async (link) => {
        const added = await api.addLink(space.id, link);
        arrive(added);
        if (!added.already && !added.missing)
          toast.add({ title: "Saved", description: added.source.title });
      }}
      onSelect={(id) => {
        setOpenLibrary(false);
        setToType(false);
        select(id);
      }}
      going={going}
      onGoing={setGoing}
      onGoTo={goTo}
      startTyping={toType}
      onOverview={() => {
        setOpenLibrary(false);
        setOverview(true);
      }}
      startInLibrary={openLibrary}
      onCreate={(name) => setNaming(name.trim())}
      onDelete={() => remove(space)}
      onSignOut={onSignOut}
    />
  );
}

function Notices({
  login,
  storage,
  error,
  onRetry,
}: {
  login: LoginStatus | null;
  storage: StorageStatus | null;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <>
      {error && <Callout tone="danger">{error}</Callout>}
      {login?.ok === false && (
        <Callout
          tone="warning"
          title="Claude is not ready"
          action={
            <Button size="sm" onClick={onRetry}>
              Check again
            </Button>
          }
        >
          {login.reason}
        </Callout>
      )}
      {storage?.error && (
        <Callout tone="warning" title="Your files are not in S3 yet">
          {storage.error} {storage.waiting > 0 && `${storage.waiting} waiting on this computer.`}{" "}
          Co-Bench keeps trying, and nothing is lost.
        </Callout>
      )}
      {login?.ok && login.account.extraUsage && (
        <Callout tone="warning">
          Paid extra usage is on in your Claude account. Turn it off in your Claude settings to be
          sure you never pay more than your plan.
        </Callout>
      )}
      {login?.ok && login.standIn && (
        <Callout tone="note">Sample answers. Claude is not connected.</Callout>
      )}
    </>
  );
}

function NewSpace({
  firstName,
  notices,
  onCreate,
  onCancel,
  onRestore,
}: {
  firstName: string;
  notices: React.ReactNode;
  onCreate: (name: string, purpose: SpacePurpose) => Promise<void>;
  onCancel?: () => void;
  onRestore: (space: Space) => void;
}) {
  const [name, setName] = useState(firstName);
  const [purpose, setPurpose] = useState<SpacePurpose | null>(null);
  const [missing, setMissing] = useState(false);
  const [making, setMaking] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const make = async (text: string) => {
    // The box empties itself after this, so the name goes back in until the space is there.
    queueMicrotask(() => setName(text));
    if (purpose) {
      setMaking(true);
      await onCreate(text.trim(), purpose);
      setMaking(false);
    } else setMissing(true);
  };
  const [deleted, setDeleted] = useState<Space[]>([]);
  // Without this list, a new space can still be made.
  useEffect(() => void api.deletedSpaces().then(setDeleted, () => {}), []);
  return (
    <Home title="What is this space for?" notices={notices}>
      <PurposeList
        value={purpose}
        onPick={(picked) => {
          setPurpose(picked);
          setMissing(false);
        }}
        // A click or tap is done choosing. Arrow keys may still be moving through the list.
        onDone={() => box.current?.focus()}
      />
      {missing && <Callout tone="warning">Pick what it is for first.</Callout>}
      <PromptInput
        value={name}
        onValueChange={setName}
        textareaRef={box}
        allowAttachments={false}
        maxLength={60}
        placeholder={`Name it, such as ${PURPOSE_TEXT[purpose ?? "learn"].example}`}
        label="Name of the new space"
        disabled={making}
        onSend={(m) => void make(m.text)}
      />
      {onCancel && (
        <Button variant="ghost" onClick={onCancel} className="self-center">
          Cancel
        </Button>
      )}
      {!!deleted.length && (
        <section aria-label="Deleted spaces" className="flex flex-col items-center gap-2">
          <p className="text-[14px] text-fg-2">Deleted in the last {KEEP_DELETED_DAYS} days</p>
          <div className="flex flex-wrap justify-center gap-2">
            {deleted.map((space) => (
              <Button key={space.id} onClick={() => onRestore(space)}>
                {`Restore ${space.name}`}
              </Button>
            ))}
          </div>
        </section>
      )}
    </Home>
  );
}

function Home({
  title,
  notices,
  children,
}: {
  title: string;
  notices: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="relative flex min-h-0 flex-1 flex-col items-center overflow-x-hidden overflow-y-auto bg-page px-4 pb-8 text-fg">
      <div className="my-auto flex w-full max-w-[680px] flex-col gap-6 py-6">
        <h1 className="text-center text-[34px] leading-[1.1] font-medium tracking-tight text-balance">
          {title}
        </h1>
        {children}
        {notices}
      </div>
    </main>
  );
}

function SpaceScreen({
  space,
  spaces,
  notices,
  account,
  models,
  choice,
  onPick,
  gemini,
  onCheckGemini,
  onGemini,
  geminiLimits,
  onCheckGeminiLimits,
  onStandIn,
  onOther,
  skills,
  onSkillsChange,
  onUsageChange,
  adding,
  arrived,
  onLink,
  onSelect,
  going,
  onGoing,
  onGoTo,
  startTyping,
  onCreate,
  onOverview,
  startInLibrary,
  onDelete,
  onSignOut,
}: {
  space: Space;
  spaces: Space[];
  notices: React.ReactNode;
  account: Account | null;
  models: ModelOption[];
  choice: Choice;
  onPick: (change: Partial<Choice>) => void;
  gemini: GeminiStatus | null;
  onCheckGemini: () => Promise<GeminiStatus>;
  onGemini: (status: GeminiStatus) => void;
  geminiLimits: PlanLimit[] | null;
  onCheckGeminiLimits: () => void;
  onStandIn: (other: Choice, until: string | null) => void;
  onOther: (wantsGemini: boolean, first: string | null) => Choice;
  skills: SkillList;
  onSkillsChange: (skills: SkillList) => void;
  onUsageChange: () => void;
  adding: Adding;
  arrived: number;
  onLink: (link: string) => Promise<void>;
  onSelect: (id: string) => void;
  /** Whether the list that reaches everything is open. */
  going: boolean;
  onGoing: (open: boolean) => void;
  onGoTo: (space: Space) => void;
  /** Puts the cursor in the prompt box once the space is there. */
  startTyping: boolean;
  onCreate: (name: string) => void;
  onOverview: () => void;
  startInLibrary: boolean;
  onDelete: () => Promise<void>;
  /** Only when Co-Bench has a password. */
  onSignOut?: () => void;
}) {
  const [view, setView] = useState<SpaceView | null>(null);
  const [settingUpGemini, setSettingUpGemini] = useSigningIn();
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(true);
  const { draft, attached, setAttached } = useDraft(space.id);
  const [picked, setPicked] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [managing, setManaging] = useState(false);
  const [library, setLibrary] = useState<LibraryView | null>(startInLibrary ? "library" : null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  const goToSource = useCallback((id: string) => {
    setTarget({ id });
    setLibrary("library");
  }, []);
  /** The id of a plan, or "all" for the list of them. */
  const [planShown, setPlanShown] = useState<string | null>(null);
  const [profile, setProfile] = useState(false);
  const [usage, setUsage] = useState(false);
  const [reading, setReading] = useState<Source | null>(null);
  /** The source in a window of its own, opened without its card. */
  const [opened, setOpened] = useState<string | null>(null);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [repeatsOpen, setRepeatsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [practicing, setPracticing] = useState(false);
  const toast = useToast();
  const last = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** Prompts that waited here. They start by themselves, maybe while the user still reads. */
  const queued = useRef(new Set<string>());
  const savedByWorkers = useRef(0);
  const [managingWorkers, setManagingWorkers] = useState(false);
  const [report, setReport] = useState<Pick<Worker, "id" | "title"> | null>(null);
  const [unseen, setUnseen] = useState(false);
  const [dock, setDock] = useState(0);
  // The prompt grows with its text, and the newest question fills exactly what is left above it.
  const measureDock = useCallback((footer: HTMLElement | null) => {
    if (!footer) return;
    const measure = () => setDock(footer.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(footer);
    return () => observer.disconnect();
  }, []);

  const load = useCallback(
    () => api.space(space.id).then(setView, (e) => setError(message(e))),
    [space.id],
  );
  useEffect(() => {
    if (arrived) void load();
  }, [arrived, load]);
  const update = useCallback((turn: Turn) => {
    setView(
      (v) =>
        v && {
          ...v,
          turns: v.turns.some((t) => t.id === turn.id)
            ? v.turns.map((t) => (t.id === turn.id ? turn : t))
            : [...v.turns, turn],
        },
    );
  }, []);
  // Loading on every connect also catches up after the program was restarted.
  useEffect(
    () =>
      api.watch(
        space.id,
        (event) => {
          if ("queue" in event) {
            const { queue } = event;
            for (const { id } of queue.waiting) queued.current.add(id);
            return setView((v) => v && { ...v, queue });
          }
          if ("workers" in event) {
            const { workers } = event;
            setView((v) => v && { ...v, workers });
            // What a worker saved is in the library right away.
            const saved = workers.reduce(
              (n, w) => n + w.steps.filter((s) => s.kind === "save" || s.kind === "inbox").length,
              0,
            );
            if (saved > savedByWorkers.current) void load();
            savedByWorkers.current = saved;
            return;
          }
          if ("tables" in event) return setView((v) => v && { ...v, ...event });
          if ("plans" in event) return setView((v) => v && { ...v, ...event });
          if ("jobs" in event) return setView((v) => v && { ...v, ...event });
          if ("pc" in event) return setView((v) => v && { ...v, ...event });
          if ("library" in event) return void load();
          const { turn } = event;
          if (turn.status === "running") return update(turn);
          void load();
          onUsageChange();
          if (isGemini(turn.usage?.model)) onCheckGeminiLimits();
        },
        (on) => {
          setConnected(on);
          if (on) void load();
        },
      ),
    [space.id, load, update, onUsageChange, onCheckGeminiLimits],
  );

  const turns = view?.turns ?? [];
  // What ran while nobody looked counts as seen once it is on the screen.
  const ran = turns.findLast((t) => t.repeat && t.status !== "running")?.id;
  useEffect(() => {
    if (!ran) return;
    const see = () => void (document.hidden || api.seen(space.id).catch(() => {}));
    see();
    document.addEventListener("visibilitychange", see);
    return () => document.removeEventListener("visibilitychange", see);
  }, [space.id, ran]);
  const busy = turns.at(-1)?.status === "running";
  // What was here when the space opened. Only what comes after that moves in.
  const [before, setBefore] = useState<Set<string> | null>(null);
  if (view && !before) setBefore(new Set(turns.map((t) => t.id)));
  const newest = turns.at(-1)?.id;
  const tells = !!turns.at(-1)?.workers.length;
  const fresh = !!newest && !!before && !before.has(newest);
  const reduce = useReducedMotion();
  const showNewest = useCallback(
    (smooth: boolean) =>
      last.current?.scrollIntoView({
        block: "start",
        behavior: smooth && !reduce ? "smooth" : "instant",
      }),
    [reduce],
  );
  useEffect(() => {
    // The user may still be reading the answer before it.
    const waited = !!newest && fresh && (queued.current.has(newest) || tells);
    if (!waited) showNewest(fresh);
    if (!waited || !last.current) return;
    const seen = new IntersectionObserver(([entry]) => setUnseen(!entry?.isIntersecting), {
      root: last.current.closest("[data-conversation]"),
      // Behind the prompt box does not count as seen.
      rootMargin: `0px 0px -${UNDER_PROMPT} 0px`,
    });
    seen.observe(last.current);
    return () => {
      seen.disconnect();
      setUnseen(false);
    };
  }, [newest, fresh, tells, showNewest]);

  // A skill that was just turned off or removed is no longer picked.
  const skill = skills.skills.find((s) => s.enabled && s.name === picked)?.name ?? null;
  const box = useRef<HTMLTextAreaElement>(null);
  const pickSkill = (name: string) => {
    setPicked(name);
    setTimeout(() => box.current?.focus());
  };
  const isThere = !!view;
  useEffect(() => {
    if (isThere && startTyping) box.current?.focus();
  }, [isThere, startTyping]);

  const send = async (
    question: string,
    attachments: PromptAttachment[],
    use: string | null = null,
    model: Choice = choice,
  ) => {
    setError(null);
    const files = attachments.flatMap((a) => a.file ?? []);
    const turn = await api.ask(space.id, question, files, subjectsOf(attachments), model, use);
    if (turn) update(turn);
    else await load();
  };
  const ask = async (
    question: string,
    attachments: PromptAttachment[] = [],
    use: string | null = null,
    model: Choice = choice,
  ) => {
    if (!question.trim() && !attachments.length && !use) return;
    draft.set("");
    setPicked(null);
    try {
      await send(question, attachments, use, model);
    } catch (e) {
      draft.set(question);
      setPicked(use);
      setAttached(attachments);
      setError(message(e));
    }
  };

  const questions = useQuestions(turns, send);
  const answering = questions?.isOpen && !skill ? questions : null;
  /** Everything in the box belongs to the answer, however it is sent. */
  const answer = async (own: string, files: PromptAttachment[], options: string[]) => {
    if (!questions) return;
    draft.set("");
    setAttached([]);
    try {
      await questions.onAnswer({ picked: options, own }, files);
    } catch (e) {
      draft.set(own);
      setError(message(e));
    }
  };
  const askAgain = async (turn: Turn, model: Choice = choice) => {
    try {
      if (turn.workers[0]) return await api.worker(space.id, turn.workers[0].id, "tell");
      const files = await api.files(turn);
      await ask(
        turn.question,
        [
          ...files.map((file) => ({
            id: file.name,
            name: file.name,
            size: file.size,
            type: file.type,
            file,
          })),
          ...turn.about.map((about) => tagOf(space.id, about)),
        ],
        turn.steps.find((s) => s.kind === "skill")?.detail ?? null,
        model,
      );
    } catch (e) {
      setError(message(e));
    }
  };
  /** The other plan takes the question that could not be answered, and everything after it until the first one resets. */
  const goOnWith = async (turn: Turn, wantsGemini: boolean) => {
    const status = wantsGemini && gemini?.state !== "ok" ? await onCheckGemini() : gemini;
    if (wantsGemini && status?.state !== "ok") return setSettingUpGemini(true);
    const first = wantsGemini && status?.state === "ok" ? (status.models[0]?.id ?? null) : null;
    if (wantsGemini && !first) return complain(new Error("Google offers no Gemini models."));
    const other = onOther(wantsGemini, first);
    try {
      await api.handOver(space.id, other);
    } catch (e) {
      return complain(e);
    }
    const [next, later] = wantsGemini ? ["Gemini", "Claude"] : ["Claude", "Gemini"];
    const until =
      turn.planLimit?.resetsAt ?? fullUntil(wantsGemini ? account?.limits : geminiLimits);
    onStandIn(other, until);
    toast.add({
      title: until ? `${next} answers until ${timeText(until)}` : `${next} answers now`,
      description: until
        ? `Then ${later} is back by itself.`
        : `Pick ${later} again under the prompt when its limit has reset.`,
    });
    await askAgain(turn, other);
  };
  const now = useNow(!!view?.turns.at(-1)?.planLimit);
  /** What to say and offer when a plan is used up. */
  const wayOut = (turn: Turn): WayOut | undefined => {
    if (!turn.planLimit) return;
    const wantsGemini = !isGemini(turn.usage?.model);
    const [out, other] = wantsGemini ? ["Claude", "Gemini"] : ["Gemini", "Claude"];
    const back = turn.planLimit.resetsAt;
    if (back && Date.parse(back) <= now) return { note: `${out} is back, so you can ask again.` };
    const otherLimits = wantsGemini ? geminiLimits : account?.limits;
    const otherFull = otherLimits?.some((l) => l.usedPercent >= 100);
    const otherUntil = fullUntil(otherLimits);
    return {
      note: [
        back && `${out} is back ${timeText(back)}.`,
        otherFull &&
          `${other} is used up too${otherUntil ? `, until ${timeText(otherUntil)}` : ""}.`,
      ]
        .filter(Boolean)
        .join(" "),
      ...(!otherFull &&
        (wantsGemini || account) && {
          switchTo: { label: `Continue with ${other}`, go: () => goOnWith(turn, wantsGemini) },
        }),
    };
  };

  /** A toast also shows over an open panel. */
  const complain = (e: unknown) =>
    toast.add({ tone: "error", title: "That did not work", description: message(e) });
  /** Changes the library, then shows it as it is now. */
  const change = (done: Promise<unknown>) => void done.then(load, complain);
  const nameOf = (sources: Source[]) =>
    sources.length > 1 ? `${sources.length} sources` : sources[0]?.title;
  const shelve = (sources: Source[], on: boolean) => {
    const move = async () => {
      await api.shelve(space.id, sources, on);
      if (on) return;
      toast.add({
        title: sources.every((s) => s.from) ? "Taken out of this library" : "Deleted",
        description: nameOf(sources),
        action: { label: "Undo", onClick: () => shelve(sources, true) },
      });
    };
    change(move());
  };
  const moveTo = (sources: Source[], folder: string | null) => {
    const back = async () => {
      for (const [from, inside] of Map.groupBy(sources, (s) => s.folder))
        await api.move(space.id, inside, from);
    };
    const move = async () => {
      await api.move(space.id, sources, folder);
      // One source shows where it is, right where it was moved.
      if (sources.length > 1)
        toast.add({
          title: `Moved to ${folder}`,
          description: nameOf(sources),
          action: { label: "Undo", onClick: () => change(back()) },
        });
    };
    change(move());
  };
  const dismiss = (finds: Find[]) => {
    const move = async () => {
      await api.dismissFinds(space.id, finds, true);
      toast.add({
        title: "Dismissed",
        description: finds.length > 1 ? `${finds.length} finds` : finds[0]?.title,
        action: {
          label: "Undo",
          onClick: () => change(api.dismissFinds(space.id, finds, false)),
        },
      });
    };
    change(move());
  };
  /** Starts a message about a plan. The user finishes it and sends it. */
  const writeAboutPlans = (start: string) => {
    setPlanShown(null);
    questions?.onOpen(false);
    draft.set(`${start}${draft.get()}`);
    setTimeout(() => box.current?.focus(), 300);
  };
  const askAbout = (subjects: Subject[]) => {
    setReading(null);
    setLibrary(null);
    setPlanShown(null);
    // It is a new question, and not an answer to the agent's own.
    questions?.onOpen(false);
    const tags = subjects
      .map((s) => tagOf(space.id, s))
      .filter((t) => attached.every((a) => a.id !== t.id));
    const room = MAX_SUBJECTS - subjectsOf(attached).length;
    if (tags.length) setAttached([...attached, ...tags.slice(0, room)]);
    if (tags.length > room)
      toast.add({
        tone: "error",
        title: `You can ask about ${MAX_SUBJECTS} things at once`,
        description: "Take one out of the prompt box first.",
      });
    focusWhenClosed(box);
  };
  /** Starts a question for the user, who can still change it before it is sent. */
  const suggest = (question: string) => {
    setJobsOpen(false);
    setTableShown(null);
    setManagingWorkers(false);
    questions?.onOpen(false);
    draft.set([question, draft.get()].filter(Boolean).join("\n\n"));
    focusWhenClosed(box);
  };
  const scheduleActions: ScheduleActions = {
    onRun: (s) => change(api.schedule(space.id, s, "run")),
    onPause: (s, paused) => change(api.changeSchedule(space.id, s, { paused })),
    onSave: async (input, s) => {
      await (s
        ? api.changeSchedule(space.id, s, { ...input, choice })
        : api.addSchedule(space.id, input, choice));
      await load();
    },
    onDelete: (s) => {
      const move = async () => {
        await api.schedule(space.id, s, "delete");
        toast.add({
          title: "Deleted",
          description: s.title,
          action: {
            label: "Undo",
            onClick: () => change(api.addSchedule(space.id, s, choice)),
          },
        });
      };
      change(move());
    },
  };
  const answeringRepeat = busy ? (turns.at(-1)?.repeat?.id ?? null) : null;
  const jobSearches = view?.schedules.filter((s) => s.skill === JOB_RESEARCH) ?? [];
  const setsUp = (turn: Turn, title: string) =>
    turn.steps.some((s) => s.kind === "schedule" && s.detail.startsWith(title));
  const tellsOf = (turn: Turn, schedule: string) =>
    turn.workers.some((w) =>
      view?.workers.some((it) => it.id === w.id && it.schedule === schedule),
    );
  const hasJobs = !!view?.jobs.length || !!jobSearches.length;
  /** The id of a table, or "all" for the list of them. */
  const [tableShown, setTableShown] = useState<string | null>(null);
  const tableSaves = useRef(Promise.resolve());
  const undoTable = (changes: string[]) => change(api.undoTable(space.id, changes));
  const tableActions = {
    onEdit: (table: Table, edits: Edit[], said: string) => {
      // The screen does not wait for the server, and goes back to what is saved when that fails.
      try {
        const next = { ...table, ...applyEdits(table, edits).after };
        setView((v) => v && { ...v, tables: v.tables.map((t) => (t.id === table.id ? next : t)) });
      } catch (e) {
        return void complain(e);
      }
      const save = async () => {
        try {
          const { id } = await api.editTable(space.id, table.id, edits);
          toast.add({
            id: "table",
            title: said,
            action: { label: "Undo", onClick: () => undoTable([id]) },
          });
        } catch (e) {
          complain(e);
          void load();
        }
      };
      // One after the other, because a cell can belong to a row that is still on its way.
      tableSaves.current = tableSaves.current.then(save);
    },
    onNew: async (name: string, columns: NewColumn[]) => {
      try {
        const { id } = await api.addTable(space.id, name, columns);
        await load();
        return id;
      } catch (e) {
        complain(e);
        throw e;
      }
    },
    onDelete: ({ id, name }: Table) => {
      const move = async () => {
        await api.table(space.id, id, "delete");
        toast.add({
          id: "table",
          title: `Deleted ${name}`,
          action: { label: "Undo", onClick: () => tableActions.onRestore({ id }) },
        });
      };
      change(move());
    },
    onRestore: ({ id }: Pick<Table, "id">) => change(api.table(space.id, id, "restore")),
    onSeen: ({ id }: Table) => change(api.table(space.id, id, "seen")),
  };
  const [pointing, setPointing] = useState(false);
  /** Where the @ was typed that opened the list of sources. It comes back when nothing is picked. */
  const typedAt = useRef<number | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const reviews = reviewsByTask(turns);
  /** The task of the work the user is about to send, read from the prompt box, so it is still there after a reload. */
  const reviewed = (text: string) =>
    view?.plans.flatMap(tasksOf).find((t) => text.startsWith(`${REVIEW_START}${t.title}. `));
  const giveOwnView = (self: Subject | null) =>
    setAttached([
      ...attached.filter((a) => !subjectsOf([a]).some((s) => s.kind === "self")),
      ...(self ? [tagOf(space.id, self)] : []),
    ]);
  const reviewTask = (title: string) => {
    setPlanShown(null);
    questions?.onOpen(false);
    draft.set(`${REVIEW_START}${title}. ${draft.get().replace(/^Review my work: .*?\. /, "")}`);
    toast.add({
      title: "Add your work",
      description: "Attach a photo, or paste your text or code. Then send it.",
    });
    setTimeout(() => box.current?.focus(), 300);
  };
  /** Only the newest review of a task can end it, and only the user does. */
  const tickReviewed = (card: CardOf<"review">) => {
    const task = view?.plans.flatMap(tasksOf).find((t) => t.id === card.taskId);
    if (!task || card.result !== "good enough") return null;
    if (task.done) return <p className="text-[14px] text-fg-2">Ticked on your plan.</p>;
    if (reviews.get(task.id)?.at(-1)?.card !== card) return null;
    return (
      <Button
        variant="primary"
        className="self-start"
        onClick={() => change(api.tick(space.id, task.id, true))}
      >
        Tick this task
      </Button>
    );
  };
  const planSaves = useRef(Promise.resolve());
  const editThePlan = (plan: Plan, edits: PlanEdit[], said: string) => {
    let undo: PlanEdit[];
    // The screen does not wait for the server, and goes back to what is saved when that fails.
    try {
      const edited = editPlan(plan, edits, { mine: true });
      undo = edited.undo;
      setView(
        (v) => v && { ...v, plans: v.plans.map((p) => (p.id === plan.id ? edited.after : p)) },
      );
    } catch (e) {
      return void complain(e);
    }
    const save = async () => {
      try {
        await api.editPlan(space.id, plan.id, edits);
        toast.add({
          id: "plan",
          title: said,
          action: { label: "Undo", onClick: () => change(api.editPlan(space.id, plan.id, undo)) },
        });
      } catch (e) {
        complain(e);
        void load();
      }
    };
    // One after the other, because a change can build on one that is still on its way.
    planSaves.current = planSaves.current.then(save);
  };
  const today = todayHere();
  const planActions: PlanActions = {
    reviews,
    sources: view?.sources ?? [],
    today,
    busy,
    onReview: reviewTask,
    onTick: (task, done) => change(api.tick(space.id, task, done)),
    onEdit: editThePlan,
    onSettle: (plan, use) => change(api.settlePlan(space.id, plan.id, use)),
    onDelete: (plan) => {
      const move = async () => {
        await api.plan(space.id, plan.id, "delete");
        setPlanShown((shown) => shown && "all");
        toast.add({
          id: "plan",
          title: `Deleted ${plan.goal}`,
          action: {
            label: "Undo",
            onClick: () => change(api.plan(space.id, plan.id, "restore")),
          },
        });
      };
      change(move());
    },
    onChangeIt: (plan) => writeAboutPlans(`Change my plan "${plan.goal}": `),
    onSource: (source) => {
      const link = opens(source);
      if (link) window.open(link, "_blank", "noopener");
      else setReading(source);
    },
    onAsk: (question) => {
      setPlanShown(null);
      void ask(question);
    },
  };
  const planOf = ({ planId = space.id, title }: CardOf<"roadmap">) => {
    const plan = view?.plans.find((p) => p.id === planId);
    if (plan) return <PlanStages plan={plan} {...planActions} />;
    return (
      view && (
        <p className="text-[15px] [overflow-wrap:anywhere] text-fg-2">
          The plan "{title}" was deleted.
        </p>
      )
    );
  };
  const addPlan = async (goal: string) => {
    try {
      const { id } = await api.addPlan(space.id, goal);
      await load();
      return id;
    } catch (e) {
      complain(e);
      throw e;
    }
  };
  const exerciseCards = new Map(
    turns.flatMap((t) =>
      t.cards.flatMap((card, i) => (card.kind === "exercises" ? [[`${t.id}:${i}`, card]] : [])),
    ) as [string, CardOf<"exercises">][],
  );
  const exercises: ExercisesPlace = {
    today: view?.today ?? "",
    judging: new Set(
      [...turns.filter((t) => t.status === "running"), ...(view?.queue.waiting ?? [])].flatMap(
        (t) => t.about.flatMap((s) => (s.kind === "answers" ? [s.text] : [])),
      ),
    ),
    onAnswered: (turn) => {
      update(turn);
      void load();
    },
    onSend: send,
  };
  const due = view?.practice.filter((p) => isDue(p, view.today)) ?? [];
  const practiceDue = () => {
    setPracticing(false);
    void ask(PRACTICE_DUE);
  };
  /** Exercises that wait for an answer come before new ones. */
  const hasOpenExercises = [...exerciseCards.values()].at(-1)?.outcomes.includes(null);
  const kept = new Map(view?.sources.map((s) => [s.cardId, s]));

  const purpose = view?.space.purpose ?? space.purpose;
  /** Whatever is in front would hide the place the user goes to. */
  const closeAll = () => {
    for (const close of [
      setLibrary,
      setTarget,
      setPlanShown,
      setTableShown,
      setReading,
      setReport,
      setOpened,
    ])
      close(null);
    for (const close of [
      setProfile,
      setUsage,
      setJobsOpen,
      setRepeatsOpen,
      setRulesOpen,
      setPracticing,
      setManaging,
      setManagingWorkers,
      setFeedbackOpen,
      setSettingUpGemini,
      setPalette,
      setPointing,
    ])
      close(false);
    leaveWindows();
  };
  const after = (open: () => void) => () => {
    closeAll();
    open();
  };
  const showUsage = () => {
    onUsageChange();
    if (gemini?.state === "ok") onCheckGeminiLimits();
    setUsage(true);
  };
  const places = placesIn({
    pages: {
      library: after(() => setLibrary("library")),
      add: after(() => setLibrary("add")),
      ...(view?.inbox.length && { inbox: after(() => setLibrary("inbox")) }),
      plans: after(() => setPlanShown("all")),
      practice: after(() => setPracticing(true)),
      repeats: after(() => setRepeatsOpen(true)),
      tables: after(() => setTableShown("all")),
      ...(hasJobs && { jobs: after(() => setJobsOpen(true)) }),
      feedback: after(() => setFeedbackOpen(true)),
      workers: after(() => setManagingWorkers(true)),
      profile: after(() => setProfile(true)),
      rules: after(() => setRulesOpen(true)),
      usage: after(showUsage),
      skills: after(() => setManaging(true)),
      overview: after(onOverview),
    },
    plans: view?.plans ?? [],
    onPlan: (id) => after(() => setPlanShown(id))(),
    tables: view?.tables ?? [],
    onTable: (id) => after(() => setTableShown(id))(),
    skills: skills.skills,
    onSkill: (name) => after(() => pickSkill(name))(),
    models: withGemini(models, gemini),
    choice,
    onPick,
    onSetUpGemini: gemini?.state === "ok" ? undefined : after(() => setSettingUpGemini(true)),
    onNewSpace: after(() => onCreate("")),
  });
  const suggestions = [
    ...(canInterview(skills)
      ? [{ text: "Interview me first", Icon: ChatsCircleIcon, use: INTERVIEW }]
      : []),
    ...(view?.sources.length
      ? []
      : PURPOSE_TEXT[purpose].starts.map((text) => ({ text, Icon: CompassIcon, use: null }))),
  ];
  const problem = connected ? (
    error && <Callout tone="danger">{error}</Callout>
  ) : (
    <Callout tone="danger" title="No connection to Co-Bench">
      This page connects again by itself, and nothing you wrote is lost. If it stays like this,
      start Co-Bench again with <code className="font-mono">bun start</code>.
    </Callout>
  );
  const cancel = (prompt: Waiting) => {
    const move = async () => {
      await api.cancelWaiting(space.id, prompt.id, true);
      toast.add({
        title: "Prompt canceled",
        description: prompt.question || prompt.attachments[0]?.name || prompt.about[0]?.title,
        action: {
          label: "Undo",
          onClick: () => change(api.cancelWaiting(space.id, prompt.id, false)),
        },
      });
    };
    change(move());
  };
  // Asked when the space opens. After the first new prompt, it waits for the next visit.
  const stuck =
    !fresh && !busy && !questions && !view?.queue.waiting.length ? view?.stuck : undefined;
  const usesGemini = isGemini(choice.model);
  const limits = usesGemini ? geminiLimits : account?.limits;
  const workerActions = {
    models: withGemini(models, gemini),
    onStop: (w: Worker) => change(api.worker(space.id, w.id, "stop")),
    onRetry: (w: Worker) => change(api.worker(space.id, w.id, "retry")),
    onTell: (w: Worker) => change(api.worker(space.id, w.id, "tell")),
    onDismiss: (w: Worker) => change(api.worker(space.id, w.id, "dismiss")),
    onReport: setReport,
  };
  const askFromHere = useSteady((question: string, about: Subject[], use?: string) => {
    setLibrary(null);
    setReading(null);
    const on = skills.skills.find((s) => s.enabled && s.name === use)?.name ?? null;
    void ask(
      question,
      about.map((s) => tagOf(space.id, s)),
      on,
    );
  });
  const fromHere = useMemo(
    () => ({ spaceId: space.id, goTo: goToSource, onAsk: askFromHere }),
    [space.id, goToSource, askFromHere],
  );
  const askAboutThese = useSteady(askAbout);
  const openSource: OpenSource = (id) => {
    const source = view?.sources.find((s) => s.id === id);
    if (source?.hasCopy) return () => setReading(source);
    const link = source && opens(source);
    return link ? () => window.open(link, "_blank", "noopener") : undefined;
  };

  const settled = useSettled(turns);
  const writing = turns.findLast((t) => t.status === "running");
  const { turns: _, ...rest } = view ?? { turns };
  const usedByTurns = [
    ...Object.values(rest),
    settled,
    // A card it already shows can change what an older one offers.
    writing?.id,
    writing?.cards.length,
    before,
    choice,
    skills,
    today,
  ];

  const prompt = (
    <div className="flex w-full flex-col gap-2 *:pointer-events-auto">
      {unseen && (
        <Button
          className="self-center"
          trailingIcon={<ArrowDownIcon size={16} />}
          onClick={() => showNewest(true)}
        >
          See the next answer
        </Button>
      )}
      {/* The chat scrolls behind these, so together they are one solid surface. */}
      <div className="flex flex-col gap-2 rounded-2xl bg-page empty:hidden">
        {problem}
        {!answering && (
          <FromDraft draft={draft} read={(text) => reviewed(text)?.id}>
            {() => {
              const task = reviewed(draft.get());
              const own = subjectsOf(attached).find((s) => s.self?.taskId === task?.id);
              return task && <JudgeYourself task={task} given={own?.self} onGive={giveOwnView} />;
            }}
          </FromDraft>
        )}
        {stuck && (
          <StuckQuestion
            stuck={stuck}
            onAsk={(question) => {
              change(api.stopAsking(space.id, stuck.task.id));
              void ask(question);
            }}
            onDone={() => change(api.tick(space.id, stuck.task.id, true))}
            onClose={() => change(api.stopAsking(space.id, stuck.task.id))}
          />
        )}
        {view &&
          !stuck &&
          !busy &&
          !questions &&
          !hasOpenExercises &&
          !view.queue.waiting.length && (
            <PracticeNotice
              spaceId={space.id}
              due={due}
              today={view.today}
              onPractice={practiceDue}
            />
          )}
        {view && <WorkerDock workers={view.workers} {...workerActions} />}
        {view && (
          <Queue
            spaceId={space.id}
            queue={view.queue}
            busy={busy}
            onCancel={cancel}
            onError={complain}
          />
        )}
      </div>
      <FromDraft draft={draft} read={(text) => text}>
        {(text) => (
          <PromptInput
            value={text}
            onValueChange={(next) => {
              const caret = box.current?.selectionStart ?? next.length;
              const typed = next.slice(0, caret);
              if (
                next.length === text.length + 1 &&
                /(^|\s)@$/.test(typed) &&
                view?.sources.length
              ) {
                typedAt.current = caret - 1;
                draft.set(typed.slice(0, -1) + next.slice(caret));
                return setPointing(true);
              }
              if (next !== "/") return draft.set(next);
              draft.set("");
              setPalette(true);
            }}
            textareaRef={box}
            onSend={(m) =>
              answering
                ? m.text
                  ? void answer(m.text, m.attachments ?? [], answering.picked)
                  : answering.onHold(m.attachments ?? [])
                : void ask(m.text, m.attachments, skill)
            }
            tools={
              skill
                ? [
                    {
                      id: skill,
                      label: skillTitle(skill),
                      icon: <SkillIcon name={skill} />,
                      description: "Press to leave this skill out",
                    },
                  ]
                : []
            }
            activeTools={skill ? [skill] : []}
            onActiveToolsChange={() => setPicked(null)}
            attachments={attached}
            onAttachmentsChange={setAttached}
            generating={busy}
            queues
            sendLabel={busy ? "Add to the queue" : undefined}
            onStop={() => void api.stop(space.id).catch(complain)}
            placeholder={
              skill
                ? "What about?"
                : answering
                  ? "Type your own answer"
                  : busy
                    ? "Type what comes next"
                    : "Ask, or type / for skills and @ for sources"
            }
            minRows={turns.length ? 1 : 3}
            controls={
              <ModelChoice
                models={models}
                choice={choice}
                gemini={gemini}
                onCheckGemini={() => void onCheckGemini()}
                onSetUpGemini={() => setSettingUpGemini(true)}
                onPick={onPick}
              >
                <DropdownMenu>
                  <DropdownMenuTrigger
                    variant="ghost"
                    iconOnly
                    aria-label="Add"
                    className="sm:hidden"
                  >
                    <PlusIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="top">
                    <DropdownMenuItem icon={<LightningIcon />} onClick={() => setPalette(true)}>
                      Skills
                    </DropdownMenuItem>
                    {!!view?.sources.length && (
                      <DropdownMenuItem icon={<AtIcon />} onClick={() => setPointing(true)}>
                        Sources
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      icon={<UsersThreeIcon />}
                      onClick={() => setManagingWorkers(true)}
                    >
                      Workers
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-[13px] text-fg-2 max-sm:hidden"
                  leadingIcon={<LightningIcon size={16} />}
                  onClick={() => setPalette(true)}
                >
                  Skills
                </Button>
                {!!view?.sources.length && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-[13px] text-fg-2 max-sm:hidden"
                    leadingIcon={<AtIcon size={16} />}
                    onClick={() => setPointing(true)}
                  >
                    Sources
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-[13px] text-fg-2 max-sm:hidden"
                  leadingIcon={<UsersThreeIcon size={16} />}
                  onClick={() => setManagingWorkers(true)}
                >
                  Workers
                </Button>
              </ModelChoice>
            }
          />
        )}
      </FromDraft>
      <SkillPalette
        skills={skills.skills}
        open={palette}
        onOpenChange={setPalette}
        onPick={pickSkill}
        onManage={() => setManaging(true)}
      />
      <SourcePalette
        sources={view?.sources ?? []}
        open={pointing}
        onOpenChange={(open) => {
          setPointing(open);
          const at = typedAt.current;
          if (open || at === null) return;
          // A pick also closes the list, and it clears this first or right after.
          setTimeout(() => {
            if (typedAt.current === null) return;
            typedAt.current = null;
            draft.set(`${draft.get().slice(0, at)}@${draft.get().slice(at)}`);
            box.current?.focus();
          });
        }}
        onPick={(source) => {
          typedAt.current = null;
          askAbout([sourceSubject(source)]);
        }}
        onLibrary={() => {
          typedAt.current = null;
          setLibrary("library");
        }}
      />
      {!turns.length && !!suggestions.length && (
        <Suggestions>
          {suggestions.map(({ text, Icon, use }) => (
            <Suggestion
              key={text}
              onClick={() => void ask(use ? "" : text, [], use)}
              icon={<Icon size={16} />}
              className="h-10 text-[15px]"
            >
              {text}
            </Suggestion>
          ))}
        </Suggestions>
      )}
    </div>
  );

  return (
    <FromHere value={fromHere}>
      <AskAbout value={askAboutThese}>
        <div className="flex h-dvh flex-col bg-page text-fg">
          <header className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 max-w-72 flex-1 items-center gap-1">
              <IconButton
                label="All spaces"
                tooltipSide="bottom"
                className="max-sm:hidden"
                onClick={onOverview}
              >
                <SquaresFourIcon size={18} />
              </IconButton>
              <IconButton
                label="Go to anything"
                shortcut="Ctrl P"
                tooltipSide="bottom"
                className="max-sm:hidden"
                onClick={() => onGoing(true)}
              >
                <MagnifyingGlassIcon size={18} />
              </IconButton>
              <WorkspaceSwitcher
                compact
                shortcut={false}
                aria-label="Space"
                // A phone needs the room for the name itself.
                className="max-sm:[&>span:first-child]:hidden"
                workspaces={spaces}
                value={space.id}
                onValueChange={onSelect}
                onCreate={onCreate}
              />
            </div>
            <div className="flex shrink-0 gap-1 sm:gap-2">
              {!!view?.plans.length && (
                <Button
                  variant="ghost"
                  onClick={() => setPlanShown(view.plans.length > 1 ? "all" : view.plans[0]!.id)}
                  leadingIcon={<PathIcon size={16} />}
                >
                  <span>
                    <span className="max-sm:sr-only">Plans, </span>
                    {plansText(view.plans, today)}
                  </span>
                </Button>
              )}
              {hasJobs && (
                <Button
                  variant="ghost"
                  // A phone has it in the menu.
                  className="max-sm:hidden"
                  leadingIcon={<BriefcaseIcon size={16} />}
                  onClick={() => setJobsOpen(true)}
                >
                  {`Jobs, ${view?.jobs.filter((j) => placeOf(j) === "new").length}`}
                </Button>
              )}
              {(account || usesGemini) && (
                <Button
                  variant="ghost"
                  aria-label={[
                    usesGemini ? "Gemini usage" : "Usage",
                    ...(limits ?? []).map((l) => `${l.label} ${l.usedPercent}%`),
                  ].join(", ")}
                  className="max-sm:px-1"
                  leadingIcon={limits?.length ? undefined : <GaugeIcon size={16} />}
                  onClick={showUsage}
                >
                  {limits?.length ? (
                    <LimitsNow limits={limits} provider={usesGemini ? "Gemini" : null} />
                  ) : (
                    "Usage"
                  )}
                </Button>
              )}
              <Button
                variant="secondary"
                leadingIcon={<BooksIcon size={16} />}
                onClick={() => setLibrary("library")}
              >
                <span>
                  <span className="max-sm:sr-only">Library, </span>
                  {view?.sources.length ?? 0}
                </span>
              </Button>
              <SpaceMenu
                space={space}
                purpose={purpose}
                onPurpose={(next) => {
                  const move = async () => {
                    await api.setPurpose(space.id, next);
                    toast.add({
                      title: `This space is now for: ${PURPOSE_TEXT[next].name}`,
                      description: "It counts from your next question.",
                    });
                  };
                  change(move());
                }}
                onProfile={() => setProfile(true)}
                onRules={() => setRulesOpen(true)}
                onRepeats={() => setRepeatsOpen(true)}
                due={due.length}
                onPractice={() => setPracticing(true)}
                onPlans={() => setPlanShown("all")}
                onFeedback={() => setFeedbackOpen(true)}
                onTables={() => setTableShown("all")}
                onJobs={hasJobs ? () => setJobsOpen(true) : undefined}
                onOverview={onOverview}
                onGo={() => onGoing(true)}
                onDelete={onDelete}
                describe={message}
              />
            </div>
          </header>
          {!view && <div className="mx-auto w-full max-w-[680px] p-4">{problem}</div>}
          {view && !turns.length && (
            <Home title={PURPOSE_TEXT[purpose].title} notices={notices}>
              {prompt}
            </Home>
          )}
          {!!turns.length && (
            <div className="relative flex min-h-0 flex-1 flex-col">
              {/* The conversation and the prompt share one scroller, so its scrollbar runs to the bottom of the window.
          "relative" keeps hidden screen reader text in here. Without it, that text makes the whole page scroll. */}
              <div
                ref={scroller}
                data-conversation
                style={{ "--dock": `${dock}px` } as React.CSSProperties}
                className="relative [container-type:size] min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
              >
                {/* Moving with the Tab key never lands behind the prompt. On the scroller itself, this would move the page while you type. */}
                <main className="px-4 [&_:focus-visible]:scroll-mb-(--dock)">
                  <AskSelection className="mx-auto flex max-w-[680px] flex-col gap-8 pt-4">
                    {turns.map((turn, i) => (
                      <KeptTurn
                        key={turn.id}
                        turn={turn}
                        live={i === turns.length - 1}
                        uses={usedByTurns}
                      >
                        {() => (
                          <section
                            {...chapterOf(turn)}
                            ref={i === turns.length - 1 ? last : undefined}
                            // The newest question fills the screen, so it stays at the top while its answer grows.
                            className="flex scroll-mt-4 flex-col gap-4 pb-4 last:min-h-[calc(100cqh-var(--dock)-16px)]"
                          >
                            <DayStart turn={turn} before={turns[i - 1]} />
                            {/* A drawn answer is on its exercise already. */}
                            {!turn.about.some((s) => s.kind === "answers") && (
                              <Attachments turn={turn} />
                            )}
                            <SentSubjects
                              spaceId={space.id}
                              about={turn.about}
                              open={({ kind, sourceId, text }) =>
                                kind === "answers" && exerciseCards.has(text)
                                  ? () =>
                                      document.getElementById(cardElement(text))?.scrollIntoView()
                                  : sourceId === null
                                    ? undefined
                                    : openSource(sourceId)
                              }
                            />
                            {turn.steps[0]?.kind === "skill" && (
                              <p className="-mb-2 flex items-center gap-1.5 self-end text-[14px] text-fg-2">
                                <SkillIcon name={turn.steps[0].detail} />
                                {skillTitle(turn.steps[0].detail)}
                              </p>
                            )}
                            {turn.workers.map((w) => (
                              <Button
                                key={w.id}
                                size="sm"
                                className="max-w-full self-start"
                                leadingIcon={<UsersThreeIcon size={16} />}
                                onClick={() => setReport(w)}
                              >
                                <span className="truncate">{`Done: ${w.title}`}</span>
                              </Button>
                            ))}
                            {turn.repeat && (
                              <Button
                                size="sm"
                                className="max-w-full self-start"
                                leadingIcon={<RepeatIcon size={16} />}
                                onClick={() => setRepeatsOpen(true)}
                              >
                                <span className="truncate">{turn.repeat.title}</span>
                              </Button>
                            )}
                            {turn.question && !turn.repeat && (
                              <Arrive
                                fresh={!before?.has(turn.id)}
                                className="max-w-[85%] self-end"
                              >
                                <p className="rounded-2xl bg-line-2 px-4 py-2.5 text-[16px] break-words whitespace-pre-wrap text-fg">
                                  {turn.question}
                                </p>
                                {turn.startedAt && (
                                  <p className="mt-1 text-end text-[13px] text-fg-2 tabular">
                                    {timeTitle(turn.startedAt)}
                                  </p>
                                )}
                              </Arrive>
                            )}
                            {turn.about.map(({ kind, text }) => {
                              const card = kind === "answers" && exerciseCards.get(text);
                              return (
                                card && (
                                  <Results
                                    key={text}
                                    id={text}
                                    card={card}
                                    judging={turn.status === "running"}
                                    withReasons
                                  />
                                )
                              );
                            })}
                            <Reply
                              exercises={exercises}
                              turn={turn}
                              fresh={!before?.has(turn.id)}
                              onRead={setReading}
                              onShelve={(s, on) => shelve([s], on)}
                              kept={kept}
                              onKeep={(at) => change(api.keepCard(turn, at))}
                              onProfile={() => setProfile(true)}
                              onPlan={(goal) =>
                                setPlanShown(view?.plans.find((p) => p.goal === goal)?.id ?? "all")
                              }
                              planOf={planOf}
                              onInbox={() => setLibrary("inbox")}
                              onJobs={
                                hasJobs &&
                                (turn.steps.some((s) => s.kind === "jobs") ||
                                  jobSearches.some(
                                    ({ id, title }) => setsUp(turn, title) || tellsOf(turn, id),
                                  ))
                                  ? () => setJobsOpen(true)
                                  : undefined
                              }
                              onRepeats={
                                view?.schedules.some(
                                  (s) => s.skill !== JOB_RESEARCH && setsUp(turn, s.title),
                                )
                                  ? () => setRepeatsOpen(true)
                                  : undefined
                              }
                              onRules={() => setRulesOpen(true)}
                              tick={tickReviewed}
                              onAsk={(question, about = []) =>
                                void ask(
                                  question,
                                  about.map((s) => tagOf(space.id, s)),
                                )
                              }
                              tables={{
                                all: view?.tables ?? [],
                                onOpen: setTableShown,
                                onUndo: undoTable,
                              }}
                              openSource={openSource}
                              onRetry={
                                i === turns.length - 1 ? () => void askAgain(turn) : undefined
                              }
                              wayOut={i === turns.length - 1 ? wayOut(turn) : undefined}
                            />
                            {i === turns.length - 1 && questions && (
                              <Arrive fresh={!before?.has(turn.id)}>
                                <FromDraft draft={draft} read={(text) => !!text.trim()}>
                                  {(typed) => (
                                    <Questions
                                      {...questions}
                                      typed={typed}
                                      onType={() => setTimeout(() => box.current?.focus())}
                                      onNext={() =>
                                        void answer(draft.get().trim(), attached, questions.picked)
                                      }
                                      onSkip={() => void answer("", attached, [])}
                                      onBack={() => draft.set(questions.onBack())}
                                      spaceId={space.id}
                                      onPhoto={(files) =>
                                        void answer(
                                          [draft.get().trim(), "Look at my photo"]
                                            .filter(Boolean)
                                            .join(", "),
                                          [
                                            ...attached,
                                            ...files.map((file) => ({
                                              id: `photo-${file.name}-${file.lastModified}`,
                                              name: file.name,
                                              size: file.size,
                                              type: file.type,
                                              file,
                                            })),
                                          ],
                                          questions.picked,
                                        )
                                      }
                                    />
                                  )}
                                </FromDraft>
                              </Arrive>
                            )}
                          </section>
                        )}
                      </KeptTurn>
                    ))}
                  </AskSelection>
                </main>
                <footer
                  ref={measureDock}
                  // Only what is in it takes presses, so the text beside it can be read and selected.
                  className="pointer-events-none sticky bottom-0 z-10 px-4 pb-4"
                >
                  <div className="relative mx-auto flex w-full max-w-[712px] flex-col gap-2">
                    <div className="pointer-events-auto rounded-2xl bg-page empty:hidden">
                      {notices}
                    </div>
                    {prompt}
                  </div>
                </footer>
              </div>
              <Chapters scroller={scroller} above={dock} />
            </div>
          )}
          {view && (
            <WorkersPanel
              open={managingWorkers}
              onOpenChange={setManagingWorkers}
              workers={view.workers}
              settings={view.workerSettings}
              onSettings={(workerSettings) => {
                setView({ ...view, workerSettings });
                change(api.setWorkers(workerSettings));
              }}
              {...workerActions}
            />
          )}
          {view && (
            <RepeatsPanel
              open={repeatsOpen}
              onOpenChange={setRepeatsOpen}
              schedules={view.schedules}
              workers={view.workers}
              answering={answeringRepeat}
              {...scheduleActions}
            />
          )}
          {view && (
            <TablesPanel
              tables={view.tables}
              deleted={view.deletedTables}
              shown={tableShown}
              onShow={setTableShown}
              onSuggest={() => suggest("Make me a table to keep track of ")}
              {...tableActions}
            />
          )}
          {view && (
            <PracticePanel
              practice={view.practice}
              today={view.today}
              busy={busy}
              open={practicing}
              onOpenChange={setPracticing}
              onPractice={practiceDue}
              onStop={(what) => change(api.stopPractice(space.id, what))}
            />
          )}
          {view && (
            <RulesPanel
              space={space}
              rules={view.rules}
              teaching={purpose === "learn" ? view.teaching : null}
              open={rulesOpen}
              onOpenChange={setRulesOpen}
              onSave={(rules) => {
                const save = async () => {
                  await api.setRules(space.id, rules);
                  toast.add({ title: "Saved", description: "It counts from your next question." });
                };
                change(save());
              }}
            />
          )}
          {view && (
            <JobsPanel
              jobs={view.jobs}
              schedules={jobSearches}
              workers={view.workers}
              answering={answeringRepeat}
              open={jobsOpen}
              onOpenChange={setJobsOpen}
              onDecide={(job, status, note) => change(api.decideJob(space.id, job, status, note))}
              onSetUp={() => suggest("Find jobs that fit me, and look again every Monday morning.")}
              onLearn={(gap) =>
                suggest(
                  `Make me a roadmap to learn ${gap.name}, far enough for the jobs that ask for it.`,
                )
              }
              {...scheduleActions}
            />
          )}
          <WorkerReport
            spaceId={space.id}
            worker={report}
            done={view?.workers.find((w) => w.id === report?.id)}
            onClose={() => setReport(null)}
          />
          {view && (
            <Library
              spaceId={space.id}
              sources={view.sources}
              deleted={view.deleted}
              onMove={moveTo}
              onLabel={(chosen, label, on) => change(api.label(space.id, chosen, label, on))}
              onShelve={shelve}
              inbox={view.inbox}
              view={library}
              onView={(next) => {
                if (!next) setTarget(null);
                setLibrary(next);
              }}
              target={target}
              pc={view.pc}
              adding={adding}
              onLink={onLink}
              onSaveFind={(find) => api.saveFind(space.id, find).then(load)}
              onDismiss={dismiss}
              onRead={setReading}
              onAsk={(q) => void ask(q)}
            />
          )}
          {view && (
            <ProfilePanel
              space={space}
              facts={view.facts}
              open={profile}
              onOpenChange={setProfile}
              onChange={() => void load()}
              onError={complain}
              onSignOut={onSignOut}
            />
          )}
          <FeedbackPanel
            turns={turns}
            plans={view?.plans ?? []}
            open={feedbackOpen}
            onOpenChange={setFeedbackOpen}
          />
          <PlansPanel
            {...planActions}
            plans={view?.plans ?? []}
            deleted={view?.deletedPlans ?? []}
            shown={planShown}
            onShow={setPlanShown}
            onNew={addPlan}
            onRestore={({ id }) => change(api.plan(space.id, id, "restore"))}
            onSuggest={() => writeAboutPlans("Make me a plan to ")}
          />
          <UsagePanel
            account={account}
            gemini={gemini}
            geminiLimits={geminiLimits}
            geminiFirst={usesGemini}
            onSetUpGemini={() => {
              setUsage(false);
              setSettingUpGemini(true);
            }}
            onSignOutOfGemini={() => api.signOutOfGemini().then(onGemini, complain)}
            open={usage}
            onOpenChange={setUsage}
          />
          <GeminiSignIn
            gemini={gemini}
            open={settingUpGemini}
            onOpenChange={setSettingUpGemini}
            onCheck={onCheckGemini}
            onSignedIn={(status) => {
              onGemini(status);
              if (status.state !== "ok") return;
              setSettingUpGemini(false);
              toast.add({
                title: "Gemini is ready",
                description: "Pick one of its models under the prompt box.",
              });
            }}
          />
          <SkillsPanel
            list={skills}
            onChange={onSkillsChange}
            open={managing}
            onOpenChange={setManaging}
          />
          <SourceWindow
            source={view?.sources.find((s) => s.id === opened) ?? null}
            onClose={() => setOpened(null)}
            onRead={setReading}
          />
          <SavedCopy source={reading} onClose={() => setReading(null)} />
          <GoAnywhere
            space={space}
            spaces={spaces}
            groups={places}
            sources={view?.sources}
            open={going}
            onOpenChange={onGoing}
            onSpace={onGoTo}
            onSource={({ id }) => after(() => setOpened(id))()}
          />
        </div>
      </AskAbout>
    </FromHere>
  );
}

/** Repeated steps of one kind read as one line that keeps changing. */
const grouped = (steps: Step[]) =>
  steps.reduce<Step[]>(
    (out, step) => (out.at(-1)?.kind === step.kind ? [...out.slice(0, -1), step] : [...out, step]),
    [],
  );

/** The time, kept current only while something on the page depends on it. */
/** How a message starts that asks for a review. */
const REVIEW_START = "Review my work: ";

function useNow(needed: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!needed) return;
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [needed]);
  return now;
}

/** `go` starts the same question on the other plan. */
type WayOut = { note: string; switchTo?: { label: string; go: () => Promise<unknown> } };

function SwitchButton({ label, onClick }: { label: string; onClick: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="primary"
      loading={busy}
      onClick={() => {
        setBusy(true);
        void onClick().finally(() => setBusy(false));
      }}
    >
      {label}
    </Button>
  );
}

function Reply({
  turn,
  fresh,
  onRead,
  onShelve,
  kept,
  onKeep,
  onProfile,
  onInbox,
  onJobs,
  onRepeats,
  onRules,
  onPlan,
  planOf,
  tick,
  onRetry,
  wayOut,
  onAsk,
  openSource,
  exercises,
  tables,
}: {
  turn: Turn;
  exercises: ExercisesPlace;
  tables: TablesPlace;
  /** It came in while the page was open. */
  fresh: boolean;
  onRead: (source: Source) => void;
  onShelve: (source: Source, on: boolean) => void;
  kept: Map<string | null, Source>;
  onKeep: (at: number) => void;
  onProfile: () => void;
  onInbox: () => void;
  /** Only when this answer has to do with them. */
  onJobs?: () => void;
  onRepeats?: () => void;
  onRules: () => void;
  onPlan: (goal: string) => void;
  planOf: (card: CardOf<"roadmap">) => React.ReactNode;
  tick: (card: CardOf<"review">) => React.ReactNode;
  onRetry?: () => void;
  wayOut?: WayOut;
  onAsk: (question: string, about?: Subject[]) => void;
  openSource: OpenSource;
}) {
  const cards = (
    <Cards
      turn={turn}
      fresh={fresh}
      onAsk={onAsk}
      kept={kept}
      planOf={planOf}
      tick={tick}
      exercises={exercises}
      tables={tables}
      openSource={openSource}
      onKeep={turn.status === "running" ? undefined : onKeep}
    />
  );
  if (turn.status === "running") {
    if (turn.answer)
      return (
        <>
          <StepsTaken steps={turn.steps} running />
          <GrowingMarkdown text={turn.answer} />
          {cards}
        </>
      );
    const steps = grouped(turn.steps);
    return (
      <TaskSteps aria-label="What the agent is doing">
        {steps.length ? (
          steps.map((s, i) => (
            <TaskStep
              key={i}
              status={i === steps.length - 1 ? "active" : "done"}
              label={STEP[s.kind]}
              description={s.kind === "skill" ? skillTitle(s.detail) : s.detail}
            />
          ))
        ) : (
          <TaskStep status="active" label="Thinking" />
        )}
      </TaskSteps>
    );
  }
  // A plan that is not shown as a card was changed quietly.
  const changedPlan = turn.steps.findLast(
    (s) =>
      s.kind === "roadmap" && !turn.cards.some((c) => c.kind === "roadmap" && c.title === s.detail),
  );
  const more = turn.steps.filter((s) => s.kind === "inbox").length;
  return (
    <>
      <StepsTaken steps={turn.steps} took={duration(turn)} />
      {turn.answer && <Markdown text={turn.answer} />}
      {cards}
      {!!turn.sources.length && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {turn.sources.map((source, i) => (
            <Arrive
              key={source.id}
              fresh={fresh}
              delay={Math.min(i, 7) * 0.05}
              className="flex min-w-0 flex-col gap-2"
            >
              <SourceCard source={source} onRead={onRead} onShelve={onShelve} />
              <p className="px-3 text-[15px] leading-5">{source.reason}</p>
              {source.here && (
                <div className="min-w-0 px-3">
                  <WhereButton source={source} />
                </div>
              )}
            </Arrive>
          ))}
        </div>
      )}
      {turn.status !== "done" && (
        <Callout
          tone={turn.status === "failed" ? "danger" : "note"}
          action={
            onRetry && (
              <span className="flex flex-wrap gap-2">
                {wayOut?.switchTo && (
                  <SwitchButton label={wayOut.switchTo.label} onClick={wayOut.switchTo.go} />
                )}
                <Button size="sm" onClick={onRetry}>
                  Ask again
                </Button>
              </span>
            )
          }
        >
          {[turn.error ?? "This answer was stopped.", wayOut?.note].filter(Boolean).join(" ")}
        </Callout>
      )}
      {changedPlan && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          leadingIcon={<PathIcon size={16} />}
          onClick={() => onPlan(changedPlan.detail)}
        >
          Plan updated
        </Button>
      )}
      {onJobs && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          leadingIcon={<BriefcaseIcon size={16} />}
          onClick={onJobs}
        >
          See the jobs
        </Button>
      )}
      {onRepeats && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          leadingIcon={<RepeatIcon size={16} />}
          onClick={onRepeats}
        >
          See what repeats
        </Button>
      )}
      {turn.steps.some((s) => s.kind === "rules") && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          leadingIcon={<ScalesIcon size={16} />}
          onClick={onRules}
        >
          Rule kept
        </Button>
      )}
      {!!more && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          leadingIcon={<TrayIcon size={16} />}
          onClick={onInbox}
        >
          {`${more} more in your inbox`}
        </Button>
      )}
      {turn.steps.some((s) => s.kind === "remember") && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          leadingIcon={<UserCircleIcon size={16} />}
          onClick={onProfile}
        >
          Remembered about you
        </Button>
      )}
      <AnswerFacts turn={turn} />
    </>
  );
}

// Bun would pack the whole Japanese font (7 MB) into the page's styles. Linked like this, the browser
// fetches only the pieces that hold the characters on screen.
const japanese = (
  <link rel="stylesheet" href="/fonts/noto-sans-jp/index.css" precedence="default" />
);

// A picture gets its white paper once it is there, so an empty place does not flash white. See main.css.
document.addEventListener(
  "load",
  ({ target }) => {
    if (target instanceof HTMLImageElement) target.dataset.arrived = "";
  },
  true,
);

createRoot(document.getElementById("root")!).render(
  <>
    {japanese}
    <ToastProvider>
      <Gate>{(onSignOut) => <App onSignOut={onSignOut} />}</Gate>
      {/* At the bottom it would cover the prompt box and what waits above it. */}
      <Toaster position="top-center" />
    </ToastProvider>
  </>,
);
