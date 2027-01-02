import { BooksIcon } from "@phosphor-icons/react/dist/csr/Books";
import { BrainIcon } from "@phosphor-icons/react/dist/csr/Brain";
import { BriefcaseIcon } from "@phosphor-icons/react/dist/csr/Briefcase";
import { ChatCenteredTextIcon } from "@phosphor-icons/react/dist/csr/ChatCenteredText";
import { ExamIcon } from "@phosphor-icons/react/dist/csr/Exam";
import { GaugeIcon } from "@phosphor-icons/react/dist/csr/Gauge";
import { PathIcon } from "@phosphor-icons/react/dist/csr/Path";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { RepeatIcon } from "@phosphor-icons/react/dist/csr/Repeat";
import { ScalesIcon } from "@phosphor-icons/react/dist/csr/Scales";
import { SpeedometerIcon } from "@phosphor-icons/react/dist/csr/Speedometer";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { TableIcon } from "@phosphor-icons/react/dist/csr/Table";
import { TrayIcon } from "@phosphor-icons/react/dist/csr/Tray";
import { UserCircleIcon } from "@phosphor-icons/react/dist/csr/UserCircle";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/csr/UsersThree";
import type { CommandGroup, CommandItem } from "@/components/ui/command-palette";
import { isGemini, type Choice, type ModelOption, type Skill } from "../../shared/types.ts";
import type { Plan } from "../../shared/plans.ts";
import type { Table } from "../../shared/tables.ts";
import { EFFORT_NAMES } from "./choice.tsx";
import { SkillIcon, skillTitle } from "./skills.tsx";

type Page =
  | "library"
  | "add"
  | "inbox"
  | "plans"
  | "practice"
  | "repeats"
  | "tables"
  | "jobs"
  | "feedback"
  | "workers"
  | "profile"
  | "rules"
  | "usage"
  | "skills"
  | "overview";

/** Other words for a page, for when the user does not remember its name. */
const PAGES: Record<Page, { name: string; Icon: typeof BooksIcon; words?: string[] }> = {
  library: { name: "Library", Icon: BooksIcon, words: ["sources", "saved", "my work"] },
  add: { name: "Add files or a link", Icon: PlusIcon, words: ["upload", "library"] },
  inbox: { name: "Inbox", Icon: TrayIcon, words: ["finds", "library"] },
  plans: { name: "Plans", Icon: PathIcon, words: ["roadmap", "tasks"] },
  practice: { name: "Practice", Icon: ExamIcon, words: ["exercises", "quiz"] },
  repeats: { name: "Repeats", Icon: RepeatIcon, words: ["schedule", "cron", "reminder"] },
  tables: { name: "Tables", Icon: TableIcon },
  jobs: { name: "Jobs", Icon: BriefcaseIcon, words: ["work"] },
  feedback: { name: "Feedback", Icon: ChatCenteredTextIcon, words: ["reviews"] },
  workers: { name: "Workers", Icon: UsersThreeIcon, words: ["research", "background"] },
  profile: { name: "About you", Icon: UserCircleIcon, words: ["profile", "facts", "sign out"] },
  rules: { name: "Rules", Icon: ScalesIcon, words: ["teaching"] },
  usage: { name: "Usage", Icon: GaugeIcon, words: ["limits", "tokens"] },
  skills: {
    name: "Add or turn off skills",
    Icon: StorefrontIcon,
    words: ["marketplace", "settings"],
  },
  overview: { name: "All spaces", Icon: SquaresFourIcon },
};

/** What the panel offers in an open space, besides its sources and the other spaces. */
export function placesIn({
  pages,
  plans,
  onPlan,
  tables,
  onTable,
  skills,
  onSkill,
  models,
  choice,
  onPick,
  onSetUpGemini,
  onNewSpace,
}: {
  /** What opens each page. Left out for one that this space does not have. */
  pages: Partial<Record<Page, () => void>>;
  plans: Plan[];
  onPlan: (id: string) => void;
  tables: Table[];
  onTable: (id: string) => void;
  skills: Skill[];
  onSkill: (name: string) => void;
  models: ModelOption[];
  choice: Choice;
  onPick: (change: Partial<Choice>) => void;
  /** Left out when Gemini is ready. */
  onSetUpGemini?: () => void;
  onNewSpace: () => void;
}): CommandGroup[] {
  const model = models.find((m) => m.id === choice.model);
  const inUse = (is: boolean, hint?: string) => (is ? "In use" : hint);
  return [
    {
      heading: "Go to",
      items: [
        ...(Object.keys(PAGES) as Page[]).flatMap((page): CommandItem[] => {
          const { name, Icon, words } = PAGES[page];
          const onSelect = pages[page];
          return onSelect
            ? [
                {
                  id: `page:${page}`,
                  label: name,
                  icon: <Icon size={16} />,
                  keywords: words,
                  onSelect,
                },
              ]
            : [];
        }),
        ...plans.map(({ id, goal }) => ({
          id: `plan:${id}`,
          label: goal,
          hint: "Plan",
          icon: <PathIcon size={16} />,
          onSelect: () => onPlan(id),
        })),
        ...tables.map(({ id, name }) => ({
          id: `table:${id}`,
          label: name,
          hint: "Table",
          icon: <TableIcon size={16} />,
          onSelect: () => onTable(id),
        })),
        newSpace(onNewSpace),
      ],
    },
    {
      heading: "Skills",
      items: skills
        .filter((s) => s.enabled)
        .map((s) => ({
          id: `skill:${s.name}`,
          label: skillTitle(s.name),
          hint: s.description,
          keywords: ["skill"],
          icon: <SkillIcon name={s.name} />,
          onSelect: () => onSkill(s.name),
        })),
    },
    {
      heading: "Model",
      items: [
        ...models.map((m) => ({
          id: `model:${m.id}`,
          label: m.name,
          hint: inUse(m.id === choice.model, m.description),
          keywords: ["model", isGemini(m.id) ? "gemini" : "claude"],
          icon: <BrainIcon size={16} />,
          onSelect: () => onPick({ model: m.id }),
        })),
        ...(onSetUpGemini
          ? [
              {
                id: "model:set-up",
                label: "Set up Gemini",
                keywords: ["model", "google", "sign in"],
                icon: <BrainIcon size={16} />,
                onSelect: onSetUpGemini,
              },
            ]
          : []),
      ],
    },
    {
      heading: "Effort",
      items: !model?.efforts.length
        ? []
        : [null, ...model.efforts].map((effort) => ({
            id: `effort:${effort}`,
            label: `${effort ? EFFORT_NAMES[effort] : "Default"} effort`,
            hint: inUse(effort === choice.effort),
            icon: <SpeedometerIcon size={16} />,
            onSelect: () => onPick({ effort }),
          })),
    },
  ];
}

export const newSpace = (onSelect: () => void): CommandItem => ({
  id: "page:new-space",
  label: "New space",
  keywords: ["create"],
  icon: <PlusIcon size={16} />,
  onSelect,
});
