import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ChatsCircleIcon } from "@phosphor-icons/react/dist/csr/ChatsCircle";
import { LightningIcon } from "@phosphor-icons/react/dist/csr/Lightning";
import { MicroscopeIcon } from "@phosphor-icons/react/dist/csr/Microscope";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { useEffect, useState } from "react";
import type { Market, Skill, SkillList, SkillText } from "../../shared/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { CommandPalette } from "@/components/ui/command-palette";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/search-field";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { TwoStepConfirm } from "@/components/ui/two-step-confirm";
import { api } from "./api.ts";

const NEW: SkillText = { name: "", description: "", instructions: "" };
/** A marketplace can list hundreds. Searching finds the rest. */
const SHOWN = 40;

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

/** "deep-research" reads as "Deep research". */
export const skillTitle = (name: string) =>
  name.charAt(0).toUpperCase() + name.slice(1).replaceAll("-", " ");

export const SkillIcon = ({ name, size = 16 }: { name: string; size?: number }) => {
  if (name === "deep-research") return <MicroscopeIcon size={size} />;
  if (name === "interview") return <ChatsCircleIcon size={size} />;
  return <LightningIcon size={size} />;
};

export function SkillPalette({
  skills,
  open,
  onOpenChange,
  onPick,
  onManage,
}: {
  skills: Skill[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (name: string) => void;
  onManage: () => void;
}) {
  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      hotkey={false}
      recentLimit={0}
      label="Skills"
      placeholder="Pick a skill"
      groups={[
        {
          heading: "Skills",
          items: skills
            .filter((s) => s.enabled)
            .map((s) => ({
              id: s.name,
              label: skillTitle(s.name),
              hint: s.description,
              icon: <SkillIcon name={s.name} />,
              onSelect: () => onPick(s.name),
            })),
        },
        {
          heading: "Manage",
          items: [
            {
              id: "manage",
              label: "Add or turn off skills",
              icon: <StorefrontIcon size={16} />,
              keywords: ["marketplace", "settings", "enable", "disable", "new"],
              onSelect: onManage,
            },
          ],
        },
      ]}
    />
  );
}

type View = { at: "list" } | { at: "write"; skill: SkillText } | { at: "market"; places: string[] };

export function SkillsPanel({
  list,
  onChange,
  open,
  onOpenChange,
}: {
  list: SkillList;
  onChange: (list: SkillList) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [view, setView] = useState<View>({ at: "list" });
  const [error, setError] = useState<string | null>(null);
  const go = (next: View) => {
    setError(null);
    setView(next);
  };
  /** Rejects as well as showing why, so a control can also move itself back. */
  const run = async (work: Promise<SkillList>) => {
    setError(null);
    try {
      onChange(await work);
    } catch (e) {
      setError(message(e));
      throw e;
    }
  };
  const back = () =>
    go(
      view.at === "market" && view.places.length > 1
        ? { at: "market", places: view.places.slice(0, -1) }
        : { at: "list" },
    );
  const title = {
    list: "Skills",
    write: view.at === "write" && view.skill.name ? skillTitle(view.skill.name) : "New skill",
    market: view.at === "market" ? placeName(view.places.at(-1)!) : "",
  }[view.at];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={560} maxWidth={800} resizable>
        <SheetHeader>
          <div className="flex min-w-0 items-center gap-2">
            {view.at !== "list" && (
              <IconButton label="Back" onClick={back}>
                <ArrowLeftIcon size={18} />
              </IconButton>
            )}
            <SheetTitle className="truncate">{title}</SheetTitle>
          </div>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-6 pb-6">
            {error && <Callout tone="danger">{error}</Callout>}
            {view.at === "list" && <Installed list={list} run={run} go={go} />}
            {view.at === "write" && (
              <Write
                skill={view.skill}
                onSave={(skill, isNew) =>
                  void run(api.writeSkill(skill, isNew)).then(
                    () => go({ at: "list" }),
                    () => {},
                  )
                }
              />
            )}
            {view.at === "market" && (
              <Shop
                key={view.places.at(-1)}
                place={view.places.at(-1)!}
                skills={list.skills}
                onAdd={(path) => run(api.addSkill(view.places.at(-1)!, path))}
                onOpen={(place) => go({ at: "market", places: [...view.places, place] })}
              />
            )}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** A plugin's link points at an exact version, which says nothing to a reader. */
const placeName = (place: string) =>
  place.replace("https://github.com/", "").replace(/\/tree\/[^/]+/, "");

const row = "flex items-center gap-3 border-b border-line py-3 last:border-0";

function Installed({
  list,
  run,
  go,
}: {
  list: SkillList;
  run: (work: Promise<SkillList>) => Promise<void>;
  go: (view: View) => void;
}) {
  const [place, setPlace] = useState("");
  const [opening, setOpening] = useState(false);
  const addMarket = async () => {
    if (!place.trim() || opening) return;
    setOpening(true);
    await run(api.addMarket(place)).then(
      () => setPlace(""),
      () => {},
    );
    setOpening(false);
  };
  return (
    <>
      <section>
        {list.skills.map((skill) => (
          <div key={skill.name} className={row}>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-[16px] font-medium">
                <SkillIcon name={skill.name} />
                {skillTitle(skill.name)}
                {skill.scripts && <Badge tone="warning">Partly works</Badge>}
              </p>
              <p className="mt-0.5 line-clamp-2 text-[14px] leading-5 text-fg-2">
                {skill.description}
              </p>
            </div>
            {skill.from === "you" && (
              <IconButton
                label={`Edit ${skillTitle(skill.name)}`}
                onClick={() =>
                  void api.skillText(skill.name).then(
                    (text) => go({ at: "write", skill: text }),
                    () => {},
                  )
                }
              >
                <PencilSimpleIcon size={18} />
              </IconButton>
            )}
            {skill.from !== "co-bench" && (
              <TwoStepConfirm
                size="sm"
                variant="ghost"
                aria-label={`Remove ${skillTitle(skill.name)}`}
                confirmLabel="Remove it?"
                confirmedLabel="Removed"
                onConfirm={() => void run(api.removeSkill(skill.name)).catch(() => {})}
              >
                Remove
              </TwoStepConfirm>
            )}
            <Switch
              aria-label={skillTitle(skill.name)}
              checked={skill.enabled}
              onCheckedChange={(enabled) => run(api.enableSkill(skill.name, enabled))}
            />
          </div>
        ))}
        <Button
          variant="secondary"
          className="mt-3"
          leadingIcon={<PlusIcon size={16} />}
          onClick={() => go({ at: "write", skill: NEW })}
        >
          Write a skill
        </Button>
      </section>
      <section>
        <h3 className="text-[15px] font-medium">Add from a marketplace</h3>
        {list.markets.map((market) => (
          <div key={market} className={row}>
            <p className="min-w-0 flex-1 truncate text-[16px]">{placeName(market)}</p>
            <TwoStepConfirm
              size="sm"
              variant="ghost"
              aria-label={`Remove ${placeName(market)}`}
              confirmLabel="Remove it?"
              confirmedLabel="Removed"
              onConfirm={() => void run(api.removeMarket(market)).catch(() => {})}
            >
              Remove
            </TwoStepConfirm>
            <Button
              aria-label={`Browse ${placeName(market)}`}
              onClick={() => go({ at: "market", places: [market] })}
            >
              Browse
            </Button>
          </div>
        ))}
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void addMarket();
          }}
        >
          <Input
            aria-label="Marketplace to add"
            placeholder="GitHub link, or owner/name"
            value={place}
            onValueChange={setPlace}
          />
          <Button type="submit" loading={opening} disabled={!place.trim()}>
            Add
          </Button>
        </form>
      </section>
    </>
  );
}

function Write({
  skill,
  onSave,
}: {
  skill: SkillText;
  onSave: (skill: SkillText, isNew: boolean) => void;
}) {
  const [draft, setDraft] = useState(skill);
  const isNew = !skill.name;
  const ready = draft.name.trim() && draft.description.trim() && draft.instructions.trim();
  const label = "flex flex-col gap-1.5 text-[15px] font-medium";
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSave(draft, isNew);
      }}
    >
      {isNew && (
        <label className={label} htmlFor="skill-name">
          Name
          <Input
            id="skill-name"
            maxLength={64}
            placeholder="Quiz me"
            value={draft.name}
            onValueChange={(name) => setDraft({ ...draft, name })}
          />
        </label>
      )}
      <label className={label} htmlFor="skill-when">
        When to use it
        <Textarea
          id="skill-when"
          minRows={2}
          maxLength={1024}
          placeholder="When I want to check what I remember about a topic"
          value={draft.description}
          onValueChange={(description) => setDraft({ ...draft, description })}
        />
      </label>
      <label className={label} htmlFor="skill-what">
        What the agent should do
        <Textarea
          id="skill-what"
          minRows={8}
          maxRows={24}
          maxLength={50_000}
          placeholder="Ask me five questions, one at a time. After each answer, say what was right and what I missed."
          value={draft.instructions}
          onValueChange={(instructions) => setDraft({ ...draft, instructions })}
        />
      </label>
      <Button type="submit" variant="primary" disabled={!ready} className="self-start">
        Save skill
      </Button>
    </form>
  );
}

function Shop({
  place,
  skills,
  onAdd,
  onOpen,
}: {
  place: string;
  skills: Skill[];
  onAdd: (path: string) => Promise<void>;
  onOpen: (place: string) => void;
}) {
  const [market, setMarket] = useState<Market | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => {
    api.market(place).then(setMarket, (e) => setError(message(e)));
  }, [place]);
  if (error) return <Callout tone="danger">{error}</Callout>;
  if (!market) return <p className="text-[15px] text-fg-2">Opening the marketplace…</p>;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (item: { name: string; description: string }) => {
    const text = `${item.name} ${item.description}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const items = [
    ...market.skills.filter(fits).map((skill) => ({ kind: "skill" as const, ...skill })),
    ...market.plugins.filter(fits).map((plugin) => ({ kind: "plugin" as const, ...plugin })),
  ];
  const add = async (path: string) => {
    setAdding(path);
    await onAdd(path).catch(() => {});
    setAdding(null);
  };
  return (
    <>
      <Callout tone="note">
        Other people wrote these. Only add what you trust. Co-Bench takes the instructions and never
        runs their programs.
      </Callout>
      <SearchField
        aria-label="Search this marketplace"
        placeholder={`Search ${market.skills.length + market.plugins.length}`}
        shortcut={false}
        value={query}
        onValueChange={setQuery}
      />
      {!items.length && (
        <EmptyState variant="no-results" heading="Nothing matches" description="Try other words." />
      )}
      <div>
        {items.slice(0, SHOWN).map((item) =>
          item.kind === "skill" ? (
            <div key={item.path} className={row}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-[16px] font-medium">
                  {skillTitle(item.name)}
                  {item.scripts && <Badge tone="warning">Partly works</Badge>}
                </p>
                <p className="mt-0.5 line-clamp-2 text-[14px] leading-5 text-fg-2">
                  {item.description}
                </p>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[14px] text-fg-2 underline underline-offset-2 hover:text-fg"
                >
                  Read it first
                </a>
              </div>
              {skills.some((s) => s.url === item.url) ? (
                <Badge tone="success">Added</Badge>
              ) : (
                <Button
                  size="sm"
                  aria-label={`Add ${skillTitle(item.name)}`}
                  loading={adding === item.path}
                  onClick={() => void add(item.path)}
                >
                  Add
                </Button>
              )}
            </div>
          ) : (
            <div key={`plugin ${item.name}`} className={row}>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-medium">{item.name}</p>
                <p className="mt-0.5 line-clamp-2 text-[14px] leading-5 text-fg-2">
                  {item.description}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Open ${item.name}`}
                trailingIcon={<CaretRightIcon size={14} />}
                onClick={() => onOpen(item.place)}
              >
                Open
              </Button>
            </div>
          ),
        )}
      </div>
      {items.length > SHOWN && (
        <p className="text-[14px] text-fg-2">{items.length - SHOWN} more. Search to find them.</p>
      )}
    </>
  );
}
