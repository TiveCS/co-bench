import { isInFolder, tidyFolder, topFolder } from "../shared/folders.ts";
import { type Card, type CardOf, problem, RESULTS } from "../shared/cards.ts";
import {
  applyPlan,
  basisOf,
  currentStage,
  MAX_TASKS,
  type Plan,
  type PlanEdit,
  PlanError,
  type PlanInput,
  type Task,
  tasksOf,
  type Update,
  workedOn,
} from "../shared/plans.ts";
import { PURPOSE_TEXT, type SpacePurpose } from "../shared/space-purpose.ts";
import type { Teaching, TeachingPlan } from "../shared/teaching.ts";
import type { Claim } from "../shared/claims.ts";
import type { Find, Source, Step, Subject, TranscriptLanguage, Turn } from "../shared/types.ts";
import {
  isDue,
  isUnderstood,
  NEVER,
  type Practice,
  toJudge,
  type Verdict,
  waitsForAgent,
} from "../shared/exercises.ts";
import { LINK_NAMES, type LinkKind } from "../shared/links.ts";
import { strokesOf } from "./strokes.ts";
import { type ReadySubject, readyTeaching } from "./ready-teaching.ts";
import { pdfPage, type Reader } from "./reader.ts";
import { passages } from "./search.ts";
import type { Pointed } from "./agent.ts";
import { hashOf } from "./adding.ts";
import { pageAt, startOfPage } from "../shared/pdf-pages.ts";
import { hasPicture, picturesIn, type Image, type Store } from "./store.ts";
import { readUpload, type Recording } from "./uploads.ts";
import { fetchAgain } from "./transcripts.ts";
import { findVideos } from "./youtube.ts";

const PAGE = 8_000;
/** A page is read once and not kept, so it comes in larger parts than a saved source. */
const OPEN_PAGE = 30_000;
/** What the agent can say about a transcript that did not come yet. */
const waits = (why = "The PC has not been asked yet.") =>
  `Transcripts come through the user's PC. This one did not come now: ${why} Co-Bench keeps trying and adds it by itself. The top of the library shows how far it is, with a button to try now.`;
const LIST_PAGE = 40;
/** This many of the best matches come with the paragraphs that match. The rest get one line. */
const IN_FULL = 3;

const describe = (s: Source) => ({
  id: s.id,
  title: s.title,
  kind: s.kind,
  labels: s.labels,
  folder: s.folder,
  reason: s.reason,
  url: s.url,
  ...(s.pictures.length && { pictures: s.pictures.length }),
  ...(s.pages && { pages: s.pages }),
  ...(s.from && { savedIn: s.from }),
  ...(!s.here && { inThisLibrary: false }),
});

export type SaveInput = {
  url: string;
  title: string;
  reason: string;
  labels: string[];
  folder: string | null;
};
export type NoteInput = Omit<SaveInput, "url"> & { text: string; id?: string };

export type CardInput = Omit<SaveInput, "url" | "title"> & { id: string; replaces?: string };

export type LinkInput = {
  id: string;
  other: string;
  kind: LinkKind;
  onThis: string;
  onOther: string;
};

export type VersionInput = {
  of: string;
  id: string;
  note: string;
  reason?: string;
  text?: string;
  day?: string;
  time?: string;
};

export type FileInput = Omit<SaveInput, "url"> & { id: string; text: string };

const TASKS_TOLD = 12;
const shortId = () => crypto.randomUUID().slice(0, 8);
const contentOf = ({ goal, learning, stages }: Plan) => ({ goal, learning, stages });

const CROWDED_FROM = 8;
const NEARLY_ALL = 0.75;

/** What the agent can do with one space's library during one turn. Every method returns text for the agent. */
export class LibraryTools {
  /** Sources the answer shows as cards. */
  readonly shown = new Map<string, Source>();
  #plansShown = new Set<string>();
  /** What was opened during this answer, so nothing is said about a source that was not read. */
  #opened = new Set<string>();
  #store: Store;
  #reader: Reader;
  #spaceId: string;
  #onStep: (step: Step) => void;
  #onCard: (card: Card) => string;
  #onEarlier: (turn: Turn) => void;

  constructor(
    store: Store,
    reader: Reader,
    spaceId: string,
    onStep: (step: Step) => void,
    onCard: (card: Card) => string = () => "",
    onEarlier: (turn: Turn) => void = () => {},
  ) {
    this.#store = store;
    this.#reader = reader;
    this.#spaceId = spaceId;
    this.#onStep = onStep;
    this.#onCard = onCard;
    this.#onEarlier = onEarlier;
  }

  search(query: string): string {
    this.#onStep({ kind: "library", detail: query });
    const hits = this.#store.search(this.#spaceId, query);
    if (!hits.length)
      return "Nothing saved matches. Try other words, or the other language, before you say it is not there.";
    return JSON.stringify(
      hits.map(({ source, excerpt }, i) => {
        const text = i < IN_FULL && !source.cardId ? this.#store.text(source) : null;
        const found = text
          ? passages(text, query, 2).map((p) => ({ ...p, page: pageAt(text, p.start) }))
          : [];
        return {
          ...describe(source),
          ...this.#days(source),
          ...(found.length ? { passages: found } : { excerpt }),
        };
      }),
    );
  }

  #days({ savedAt, versions }: Source) {
    return versions.length
      ? {
          versions: versions.map(({ id, at, note }, i) => ({
            picture: i + 1,
            id,
            at: this.#store.momentOf(at),
            note,
          })),
        }
      : { saved: this.#store.dayOf(savedAt) };
  }

  /** One page of short lines. The link and the reason come with a search. */
  list(folder?: string, start = 0): string {
    const all = this.#store
      .sources(this.#spaceId)
      .filter(
        (s) =>
          folder === undefined || isInFolder(s.folder?.toLowerCase() ?? null, this.#folder(folder)),
      );
    const end = start + LIST_PAGE;
    return JSON.stringify({
      total: all.length,
      sources: all.slice(start, end).map((s) => ({
        id: s.id,
        title: s.title,
        kind: s.kind,
        labels: s.labels,
        folder: s.folder,
        ...this.#days(s),
      })),
      ...(end < all.length && { more: `Continue with start=${end}.` }),
    });
  }

  /** From a character, or from a page of a PDF. */
  read(id: string, from: { start?: number; page?: number } = {}): string {
    const source = this.#require(id);
    this.#onStep({ kind: "read", detail: source.title });
    const text = this.#store.text(source);
    if (text === null && source.kind === "image") return "The user's own picture.";
    if (text === null && source.pages)
      return `This PDF has ${source.pages} pages, and they are pictures without text. Look at one with picture set to its page number.`;
    if (text === null && source.waiting)
      return `The transcript of this video is not here yet. ${waits()} You have not read it, so do not describe what is inside.`;
    if (text === null)
      return "Only the link was saved for this source. You have not read it, so do not describe what is inside.";
    this.#opened.add(id);
    const start = from.page === undefined ? (from.start ?? 0) : startOfPage(text, from.page);
    if (start === undefined)
      throw new Error(`"${source.title}" has ${source.pages ?? "no"} pages, and no ${from.page}.`);
    const end = start + PAGE;
    const page = start && source.pages ? pageAt(text, start) : undefined;
    return (
      (page && startOfPage(text, page) !== start ? `[Page ${page}, continued]\n` : "") +
      text.slice(start, end) +
      (end < text.length ? `\n\n[More follows. Continue with start=${end}.]` : "")
    );
  }

  /** Tries a waiting transcript at once, because the user is asking about it. Returns what to say when it does not come. */
  async fetchNow(id: string): Promise<string | null> {
    const source = this.#require(id);
    if (!source.waiting || !source.url) return null;
    this.#onStep({ kind: "open", detail: source.title });
    const { text, later, missing } = await this.#reader(source.url);
    if (later)
      return `The transcript of this video is not here yet. ${waits(missing)} You have not read it, so do not describe what is inside.`;
    this.#store.endWait(id, text);
    return null;
  }

  async fetchAgain(id: string, language: TranscriptLanguage): Promise<string> {
    const source = this.#require(id);
    this.#onStep({ kind: "open", detail: source.title });
    const why = await fetchAgain(this.#store, this.#reader, source, language);
    if (why)
      return `The transcript was not fetched again: ${why} ${source.hasCopy ? "The old one is still there." : "There is none yet."}`;
    return "The new transcript is saved, and the old one is gone. Read it with read_source before you say what is in it, because what you read before does not count anymore.";
  }

  /** Reads a page to judge it. Saving is a separate decision. */
  async openPage(url: string, start: number): Promise<string> {
    this.#onStep({ kind: "open", detail: URL.parse(url)?.hostname ?? "" });
    const { text, title, missing, later } = await this.#reader(url);
    if (!text && later)
      return `This video cannot be read now. ${waits(missing)} That is only for videos that are saved.`;
    if (!text) return missing ?? "This page has no text that can be read.";
    const part = text.slice(start, start + OPEN_PAGE);
    const end = start + part.length;
    return `${title ? `# ${title}\n\n` : ""}${part}${end < text.length ? `\n\n[There is more. Call open_page again with start ${end}.]` : ""}`;
  }

  async save(input: SaveInput): Promise<string> {
    const existing = this.#store.sourceByUrl(this.#spaceId, input.url);
    if (existing) {
      const source = existing.here
        ? existing
        : this.#store.share(this.#spaceId, existing, input.folder);
      this.shown.set(source.id, source);
      return existing.here
        ? `Already in the library with id ${source.id}.`
        : `${source.from ? `The space "${source.from}"` : "This space"} had already saved it, so it is now in this library too, with id ${source.id}.`;
    }
    this.#onStep({ kind: "save", detail: input.title });
    const page = await this.#reader(input.url);
    const source = this.#store.saveSource(this.#spaceId, { ...page, ...input });
    this.shown.set(source.id, source);
    if (source.pages && !source.hasCopy)
      return `Saved with id ${source.id}. ${this.read(source.id)} Look before you say what is inside.`;
    if (source.waiting)
      return `Saved with id ${source.id}, without its transcript. ${waits(page.missing)} You only know its title and description, so do not say what is inside.`;
    return source.hasCopy
      ? `Saved with id ${source.id}. ${source.pages ? `It has ${source.pages} pages, marked in its text as [Page 1] and so on. ` : ""}${source.pictures.length ? `It has ${source.pictures.length} pictures inside, marked in its text as picture:1 and so on. ` : ""}It starts: ${page.text!.slice(0, 600)}`
      : `Saved the link only, with id ${source.id}. Its words could not be read: ${page.missing ?? "nothing was found."} You only know its title and description, so do not say what is inside.`;
  }

  async findVideos(query: string): Promise<string> {
    this.#onStep({ kind: "videos", detail: query });
    const videos = await findVideos(query);
    return videos.length ? JSON.stringify(videos) : "No videos found. Try other words.";
  }

  /** Leaves good finds for the user to pick from, without reading or saving them. */
  addToInbox(finds: Pick<Find, "url" | "title" | "reason">[]): string {
    const added = finds.filter((find) => this.#store.addFind(this.#spaceId, find));
    for (const { title } of added) this.#onStep({ kind: "inbox", detail: title });
    return `${added.length} added. The user can see how many, so do not list them. The rest they already have or did not want.`;
  }

  inbox(): string {
    return JSON.stringify(
      this.#store.inbox(this.#spaceId).map(({ url, title, reason }) => ({ url, title, reason })),
    );
  }

  /** `claims` is what was held against its page during this answer or job. */
  saveNote({ id, ...input }: NoteInput, claims: Claim[] = []): string {
    const existing = id === undefined ? null : this.#requireHere(id);
    if (existing && existing.kind !== "note")
      throw new Error("Only notes can be changed. That is a saved page or video.");
    this.#onStep({ kind: "save", detail: input.title });
    const note = existing
      ? this.#store.update(this.#spaceId, existing, input)
      : this.#store.saveSource(this.#spaceId, { ...input, url: null, kind: "note", image: null });
    // Only the ones this note rests on, with those from before it was rewritten.
    const its = [...claims, ...(existing ? this.#store.claims(existing) : [])].filter(
      (c, i, all) =>
        (input.text.includes(c.url ?? c.sourceId!) || input.text.includes(c.sourceId ?? c.url!)) &&
        all.findIndex((o) => o.text === c.text && o.url === c.url) === i,
    );
    this.#store.setClaims(
      note,
      its.map((c, i) => ({ ...c, n: i + 1 })),
    );
    this.shown.set(note.id, note);
    return `Saved with id ${note.id}.${its.length ? ` It shows the ${its.length} checked claims whose links are in it.` : ""}`;
  }

  /** Keeps a card this space showed, so it opens again as it was. */
  saveCard({ id, replaces, ...about }: CardInput): string {
    const older = replaces === undefined ? undefined : this.#requireHere(replaces);
    if (older && !older.cardId) throw new Error("Only a saved card can be replaced by a card.");
    const kept = this.#store.keepCard(this.#spaceId, id, about, older);
    if (!kept) throw new Error(`No card with id ${id} that can be kept.`);
    this.#onStep({ kind: "save", detail: kept.title });
    return `Saved with id ${kept.id}. The user sees that on the card.`;
  }

  /** Says how sources go together. Both have to be read first, because a title does not tell how clear a lesson is. */
  linkSources(links: LinkInput[], userAsked = false): string {
    for (const { id, other } of links) {
      if (id === other) throw new Error("A source cannot be linked to itself.");
      for (const source of [id, other].map((one) => this.#requireHere(one)))
        if (!this.#opened.has(source.id))
          throw new Error(
            `Nothing was linked. You have not read "${source.title}" (${source.id}) during this answer. Open it with read_source first, or leave it out.`,
          );
    }
    const refused = links.filter(
      ({ id, other, kind, onThis, onOther }) =>
        !this.#store.link(
          this.#spaceId,
          { fromId: id, toId: other, kind, onFrom: onThis, onTo: onOther },
          userAsked,
        ),
    );
    if (refused.length < links.length)
      this.#onStep({ kind: "organize", detail: `${links.length - refused.length} linked` });
    return `${links.length - refused.length} linked. The user sees them when they open a source.${
      refused.length
        ? ` The user removed these links before, so they stay off: ${refused.map((l) => `${l.id} and ${l.other}`).join(", ")}.`
        : ""
    }`;
  }

  /** Puts sources that other spaces saved in this library too. */
  add(ids: string[], folder: string): string {
    const sources = ids.map((id) => this.#require(id));
    for (const source of sources) {
      this.#onStep({ kind: "save", detail: source.title });
      const added = this.#store.share(this.#spaceId, source, folder);
      this.shown.set(added.id, added);
    }
    return "Added. The user will see them as cards under your answer.";
  }

  /** The user can undo this for 30 days. */
  delete(ids: string[]): string {
    const sources = ids.map((id) => this.#requireHere(id));
    const one = sources.find((s, i) => s.id !== ids[i]);
    if (one)
      throw new Error(
        `That is one version of "${one.title}", and nothing was deleted. Take it out with take_out_version first, then delete it.`,
      );
    for (const source of sources) {
      this.#onStep({ kind: "delete", detail: source.title });
      this.#store.remove(this.#spaceId, source.id);
      this.shown.delete(source.id);
    }
    return `Deleted: ${sources.map((s) => s.title).join(", ")}. The user can restore what this space saved for 30 days, under Recently deleted in the library.`;
  }

  /** Keeps a file the user attached, now or earlier. `text` is what the agent saw, which makes a picture searchable. */
  async saveFile({ id, text, ...input }: FileInput): Promise<string> {
    const attachment = this.#store.attachment(this.#spaceId, id);
    if (!attachment) throw new Error(`No attached file with id ${id}.`);
    const bytes = await this.#store.files.read(attachment.key);
    const existing =
      this.#store.sourceByAttachment(this.#spaceId, id) ??
      (bytes && this.#store.sourceByFile(this.#spaceId, hashOf(bytes)));
    if (existing?.here) {
      this.shown.set(existing.id, existing);
      return `Already in the library as "${existing.title}" with id ${existing.id}. Nothing was changed. Use rename_sources for another title.`;
    }
    this.#onStep({ kind: "save", detail: input.title });
    if (!bytes) throw new Error(`The file "${attachment.name}" is no longer there.`);
    const upload = attachment.isImage
      ? null
      : await readUpload(new File([bytes as BlobPart], attachment.name));
    // One that cannot be opened here still has what the agent saw in it.
    const pdf =
      upload?.kind === "pdf" ? await pdfPage(bytes, attachment.name).catch(() => null) : null;
    const source = this.#store.saveSource(this.#spaceId, {
      ...input,
      url: null,
      attachmentId: id,
      fileHash: hashOf(bytes),
      kind: pdf ? "pdf" : upload ? "file" : "image",
      image: upload ? (pdf?.image ?? null) : { bytes, type: "image/webp" },
      pages: pdf?.pages,
      text: upload?.kind === "text" ? upload.text : (pdf?.text ?? text),
    });
    this.shown.set(source.id, source);
    return `Saved with id ${source.id}.`;
  }

  /** A new state of saved work, from a file the user sent or from a picture that is a source of its own. */
  async addVersion({ of, id, note, reason, text, day, time }: VersionInput): Promise<string> {
    if (time && !day) throw new Error("Give the day too.");
    const made = day && time ? this.#store.momentAt(day, time) : day;
    if (made && (time ? Date.parse(made) > Date.now() : made > this.#store.today()))
      throw new Error("That is still to come.");
    const work = this.#ownPicture(of);
    if (!this.#store.source(this.#spaceId, id)) {
      if (!this.#store.attachment(this.#spaceId, id)?.isImage)
        throw new Error(`No attached picture and no source with id ${id}.`);
      const { title, labels, folder } = work;
      await this.saveFile({ id, title, labels, folder, reason: note, text: text ?? note });
    }
    const found =
      this.#store.source(this.#spaceId, id) ?? this.#store.sourceByAttachment(this.#spaceId, id);
    const version = this.#ownPicture(found?.id ?? id);
    const isKnown = version.id === work.id;
    if (isKnown && !work.versions.some((v) => v.id === id))
      throw new Error(
        `That picture is in "${work.title}" already. To correct one of its versions, give the id of that version.`,
      );
    this.#onStep({ kind: "save", detail: work.title });
    this.#store.setVersion(this.#spaceId, work.id, isKnown ? id : version.id, {
      note,
      day: made,
      reason,
    });
    this.shown.delete(version.id);
    const now = this.#requireHere(work.id);
    this.shown.set(now.id, now);
    return `"${now.title}" now has these versions: ${JSON.stringify(this.#days(now).versions)}. Look at one with read_source, its id ${now.id} and the number of the picture.`;
  }

  takeOutVersion(of: string, id: string): string {
    const work = this.#requireHere(of);
    if (id === work.id)
      throw new Error("The first version carries the source. Take the others out instead.");
    if (!this.#store.takeOutVersion(this.#spaceId, work.id, id))
      throw new Error(`"${work.title}" has no version with id ${id}.`);
    const alone = this.#requireHere(id);
    for (const source of [this.#requireHere(work.id), alone]) this.shown.set(source.id, source);
    return `It is a source of its own again, with id ${id} and the title "${alone.title}".`;
  }

  #ownPicture(id: string): Source {
    const source = this.#requireHere(id);
    if (source.kind !== "image")
      throw new Error(
        `"${source.title}" is not a picture of the user's own. Only those have versions.`,
      );
    if (source.spaceId !== this.#spaceId)
      throw new Error(
        `"${source.title}" was saved in the space "${source.from}". Only that space can change it.`,
      );
    return source;
  }

  /** A picture the user sent earlier in the conversation. */
  async sent(id: string): Promise<Image | null> {
    const file = this.#store.attachment(this.#spaceId, id);
    const bytes = file?.isImage && (await this.#store.files.read(file.key));
    return bytes ? { bytes, type: "image/webp" } : null;
  }

  /** A recording the user sent, by its own id or by the id of the source it was kept as. */
  async recording(id: string): Promise<Recording> {
    const source = this.#store.source(this.#spaceId, id);
    const file = source?.attachmentId
      ? this.#store.attachment(source.spaceId, source.attachmentId)
      : this.#store.attachment(this.#spaceId, id);
    if (!file?.mime) throw new Error(`There is no sound or video file with id ${id}.`);
    const bytes = await this.#store.files.read(file.key);
    if (!bytes) throw new Error(`The file "${file.name}" is no longer there.`);
    this.#onStep({ kind: "listen", detail: file.name });
    return { name: file.name, bytes, kind: "recording", mime: file.mime };
  }

  /** A saved picture of the user's own, or one inside a saved page, so the agent can look at it. */
  async picture(id: string, number?: number): Promise<Image | null> {
    const source = this.#require(id);
    if (number || source.kind === "image") this.#opened.add(id);
    if (number) {
      const image = await this.#store.picture(source, number);
      if (!image)
        throw new Error(
          `"${source.title}" has ${picturesIn(source)} ${source.pages ? "pages" : "pictures"}, and no ${number}.`,
        );
      return image;
    }
    return source.kind === "image" ? this.#store.image(source) : null;
  }

  /** What the user points at. A whole source is only named, because the agent opens just the parts it needs. */
  async point({ kind, title, sourceId, picture, text }: Subject): Promise<Pointed> {
    if (kind === "answers") {
      const card = this.#store.exercises(this.#spaceId, text);
      return { title, image: null, text: card ? toJudge(text, card) : "Exercises that are gone." };
    }
    const source = sourceId === null ? null : this.#store.source(this.#spaceId, sourceId);
    const number = picture ?? 0;
    const seen = kind === "step" || kind === "picture" || source?.kind === "image";
    const image =
      source && seen && picture !== null
        ? await (number ? this.#store.picture(source, number) : this.#store.image(source))
        : null;
    const named = source ? `"${source.title}", id ${source.id}` : null;
    const place = source?.pages && number ? `page ${number} of ` : "";
    const shows = image ? " It follows as a picture." : "";
    const gone = sourceId !== null && !source ? " Its source is no longer in the library." : "";
    if (kind === "job")
      return { title, image, text: `A job on the Jobs page, "${title}":\n${text}` };
    if (kind === "step") return { title, image, text: `${title}\n${text}${gone}${shows}` };
    if (kind === "text")
      return {
        title,
        image,
        text: `A passage from ${named ? place + named : "this conversation"}:${gone}\n"""\n${text}\n"""`,
      };
    if (!named) return { title, image, text: `"${title}".${gone}` };
    if (kind === "source") {
      const links = this.#store
        .links(this.#spaceId, source!)
        .map(
          (l) => `\n- ${LINK_NAMES[l.side]}: "${l.source.title}", id ${l.source.id}. ${l.reason}`,
        );
      const goesWith = links.length ? `\nIt is linked to:${links.join("")}` : "";
      return {
        title,
        image,
        text: `The source ${named}.${shows || " Open it with read_source."}${goesWith}`,
      };
    }
    const version = number ? source!.versions[number - 1] : undefined;
    const what = version
      ? `version ${number} of `
      : place || (number ? `picture:${number} of ` : "the cover of ");
    return {
      title,
      image,
      text: `Exactly ${what}${named}.${shows || " It could not be opened."}`,
    };
  }

  caption(id: string, number: number): string {
    const source = this.#require(id);
    this.#onStep({ kind: "read", detail: source.title });
    if (source.pages) return `Page ${number} of "${source.title}".`;
    const version = this.#days(source).versions?.[number - 1];
    if (version) return `Version ${number} of "${source.title}", ${version.at}. ${version.note}`;
    return `picture:${number} of "${source.title}". Caption: ${source.pictures[number - 1]?.caption || "none"}`;
  }

  /** Makes a plan, or changes one as a whole. What the user finished or wrote is only dropped when they start over. */
  setPlan(
    input: PlanInput,
    {
      id,
      startOver = false,
      withoutResearch = false,
    }: { id?: string; startOver?: boolean; withoutResearch?: boolean } = {},
  ): string {
    const old = id === undefined ? null : this.#requirePlan(id);
    const twin = this.plans().find((p) => p.goal.toLowerCase() === input.goal.toLowerCase());
    if (!old && twin)
      throw new PlanError(
        `There is a plan "${twin.goal}" already, with id ${twin.id}. Give that id to change it.`,
      );
    for (const source of basisOf(input)) {
      const { hasCopy, title } = this.#requireHere(source);
      if (!hasCopy)
        throw new PlanError(`You could not read "${title}", so no stage can build on it.`);
    }
    const isNew = startOver || !old;
    // The user cannot see that a plan for learning from memory is wrong, so this is not left to the instructions.
    if (isNew && input.learning && !withoutResearch && basisOf(input).length < 2)
      throw new PlanError(
        "A new plan for learning needs research first. Use the roadmap skill, or search for how real courses teach this, save at least two with save_source, and name them in sourceIds.",
      );
    for (const { sourceId } of input.stages.flatMap((s) => s.tasks))
      if (sourceId) this.#requireHere(sourceId);
    const content = applyPlan(startOver ? null : old, input, shortId);
    const tasks = tasksOf(content);
    if (!tasks.length) throw new PlanError("A plan needs at least one task.");
    if (tasks.length > MAX_TASKS) throw new PlanError(`A plan holds ${MAX_TASKS} tasks at most.`);
    const kept = new Set(tasks.map((t) => t.id));
    const lost =
      old && !startOver
        ? tasksOf(old).filter((t) => (t.done || t.mine || t.updates) && !kept.has(t.id))
        : [];
    if (lost.length)
      throw new PlanError(
        `The user finished, worked on or wrote these, so keep them with their ids: ${lost.map((t) => `"${t.title}", id ${t.id}`).join("; ")}. To drop one they no longer want, use change_plan. Set startOver only when they want a new plan in place of this one.`,
      );
    // A plain list has nothing to look over first.
    const isDraft = !!old?.draft || (isNew && (!!old || input.learning || input.stages.length > 1));
    const before = old?.draft ? old.draft.old : old && contentOf(old);
    const next = { ...content, ...(isDraft && { draft: { old: before } }) };
    let plan: Plan;
    if (old) this.#store.savePlan((plan = { ...next, id: old.id }));
    else plan = this.#store.addPlan(this.#spaceId, next);
    this.#onStep({ kind: "roadmap", detail: plan.goal });
    this.#showPlan(plan);
    return `Saved${isDraft ? " as a draft, until the user accepts it" : ""}. The user sees it under your answer, so do not repeat it. ${this.readPlan(plan.id)}`;
  }

  /** The card always shows the newest version, so one for each answer is enough. */
  #showPlan({ id, goal }: Plan) {
    if (!this.#plansShown.has(id)) this.#onCard({ kind: "roadmap", title: goal, planId: id });
    this.#plansShown.add(id);
  }

  /** Changes some tasks, and leaves the rest of the plan as it is. */
  changePlan({
    id,
    name,
    add = [],
    change = [],
    remove = [],
    deletePlan = false,
  }: {
    id: string;
    name?: string;
    add?: (Omit<Task, "id" | "done"> & { stage?: string })[];
    change?: (Partial<Omit<Task, "updates">> & {
      id: string;
      stage?: string;
      doneDay?: string;
      update?: Partial<Update>;
      removeUpdates?: string[];
    })[];
    remove?: string[];
    deletePlan?: boolean;
  }): string {
    const plan = this.#requirePlan(id);
    if (deletePlan) {
      this.#store.deletePlan(this.#spaceId, id);
      this.#onStep({ kind: "delete", detail: plan.goal });
      return `Deleted "${plan.goal}". The user can restore it for 30 days, on the Plans page.`;
    }
    const edits: PlanEdit[] = name ? [{ do: "rename", goal: name }] : [];
    const stages = plan.stages.map((s) => ({ id: s.id, name: s.name }));
    const stageOf = (wanted: string) => {
      const known = stages.find((s) => s.name.toLowerCase() === wanted.trim().toLowerCase());
      if (known) return known.id;
      const made = { id: shortId(), name: wanted.trim() };
      stages.push(made);
      edits.push({ do: "add stage", ...made });
      return made.id;
    };
    const here = () => currentStage(plan)?.id ?? stages.at(-1)!.id;
    for (const { stage, ...task } of add) {
      if (task.sourceId) this.#requireHere(task.sourceId);
      edits.push({
        do: "add task",
        stage: stage === undefined ? here() : stageOf(stage),
        task: { ...task, id: shortId() },
      });
    }
    for (const { id: task, stage, doneDay, update, removeUpdates = [], ...values } of change) {
      if (values.sourceId) this.#requireHere(values.sourceId);
      for (const day of [doneDay, update?.day])
        if (day && day > this.#store.today())
          throw new PlanError(`${day} is still to come, so nothing was done on it yet.`);
      if (doneDay) Object.assign(values, { done: true, doneAt: doneDay });
      if (Object.keys(values).length || stage !== undefined)
        edits.push({
          do: "set task",
          id: task,
          task: values,
          ...(stage !== undefined && { stage: stageOf(stage) }),
        });
      if (update) {
        const old = tasksOf(plan)
          .find((t) => t.id === task)
          ?.updates?.find((u) => u.id === update.id);
        if (update.id && !old) throw new PlanError(`That task has no update with id ${update.id}.`);
        edits.push({
          do: "set update",
          id: task,
          update: {
            id: shortId(),
            day: this.#store.today(),
            note: "",
            ...(!old && !update.day && { at: new Date().toISOString() }),
            ...old,
            ...update,
          },
        });
      }
      for (const gone of removeUpdates) edits.push({ do: "remove update", id: task, update: gone });
    }
    for (const task of remove) edits.push({ do: "remove task", id: task });
    if (!edits.length) throw new PlanError("Nothing to change was given.");
    const { goal } = this.#store.editPlan(this.#spaceId, id, edits, false);
    this.#onStep({ kind: "roadmap", detail: goal });
    return `Changed. The user can open it under your answer.\n${this.plansNow()}`;
  }

  #requirePlan(id: string): Plan {
    const plan = this.#store.plan(this.#spaceId, id);
    if (!plan) throw new PlanError(`No plan with id ${id} in this space.`);
    return plan;
  }

  teaching(): Teaching | null {
    return this.#store.teaching(this.#spaceId);
  }

  useReadyTeaching(subject: ReadySubject): string {
    this.#store.setTeaching(this.#spaceId, subject);
    this.#onStep({ kind: "teaching", detail: readyTeaching(subject).subject });
    return `Teach by these from now on, in this answer too:\n${JSON.stringify(readyTeaching(subject).rules)}`;
  }

  saveTeaching({ subject, rules }: TeachingPlan): string {
    const teaching = {
      subject,
      ready: false,
      rules: rules.map(({ name, text, sourceId }) => {
        const source = sourceId === undefined ? null : this.#requireHere(sourceId);
        if (source && !source.hasCopy)
          throw new Error(`You could not read "${source.title}", so no rule can come from it.`);
        return { name, text, source: source && { title: source.title, url: source.url } };
      }),
    };
    if (new Set(rules.flatMap((r) => r.sourceId ?? [])).size < 2)
      throw new Error(
        "Rules for teaching need research. Read how at least two teachers or studies do it, save them with save_source, and name them in sourceId.",
      );
    this.#store.setTeaching(this.#spaceId, teaching);
    this.#onStep({ kind: "teaching", detail: subject });
    return "Saved. The user can read them under Rules. Teach by them from now on.";
  }

  setPurpose(purpose: SpacePurpose): string {
    this.#store.setPurpose(this.#spaceId, purpose);
    this.#onStep({ kind: "purpose", detail: PURPOSE_TEXT[purpose].name });
    return `This space is now for: ${PURPOSE_TEXT[purpose].name}. ${PURPOSE_TEXT[purpose].what}.`;
  }

  /** Judges the user's work. The review stays on its task, and only the user ticks it. */
  review(input: Omit<CardOf<"review">, "kind" | "mine">): string {
    const plan = input.taskId ? this.#store.planWith(this.#spaceId, input.taskId) : null;
    if (input.taskId && !plan)
      throw new Error("No task has that id. Call read_plan to get ids, or leave taskId out.");
    const mine = input.taskId ? this.#store.selfReview(this.#spaceId, input.taskId) : null;
    this.card({ kind: "review", ...input, ...(mine && { mine }) });
    // Work that was shown is movement, so nobody asks whether they are stuck.
    if (plan) this.#store.savePlan(plan);
    return `The user sees the review under your answer${plan ? " and on the task. They tick it themselves, so do not mark it done" : ""}. Do not repeat what is in it.${
      mine
        ? ` Before you judged, they said this about it themselves: "${RESULTS[mine.result]}"${mine.why && `, because "${mine.why}"`}. The card shows both. ${
            mine.result === input.result
              ? "You agree on the result."
              : "You do not agree. Your result stays, unless they saw something that you missed."
          } Say in one or two sentences what they saw right or missed, and where to look next time to see it themselves.`
        : ""
    }`;
  }

  /** Writes verdicts on answers that only the agent could judge. */
  judgeAnswers(
    id: string,
    answers: { number: number; verdict: Verdict; why: string; better?: string; source?: string }[],
  ): string {
    const card = this.#store.exercises(this.#spaceId, id);
    if (!card)
      throw new Error("There are no exercises with that id. Use the set id you were given.");
    const waiting = new Set(waitsForAgent(card).map((at) => at + 1));
    const other = answers.find((a) => !waiting.has(a.number));
    if (other)
      throw new Error(
        `Number ${other.number} does not wait for you. These do: ${[...waiting].join(", ") || "none"}.`,
      );
    for (const { number, verdict, why, better, source } of answers) {
      const { reply } = card.outcomes[number - 1]!;
      const turn = this.#store.setOutcome(this.#spaceId, id, number - 1, {
        reply,
        verdict,
        why: [why],
        better: better || null,
        source: source ?? null,
        back: null,
      });
      this.#onEarlier(turn);
      waiting.delete(number);
    }
    this.#onStep({ kind: "practice", detail: card.title });
    return waiting.size
      ? `Kept. Still to judge: ${[...waiting].join(", ")}.`
      : "Kept. The user sees each verdict with its reason on the exercise, so do not repeat them. Say in one or two sentences what went wrong more than once and what to do about it, or what they can do now.";
  }

  /** What was practiced, for the agent. */
  practice(): string {
    const all = this.#store.practice(this.#spaceId);
    if (!all.length) return "Nothing was practiced here yet.";
    const today = this.#store.today();
    return JSON.stringify(
      all.slice(0, 60).map((p) => ({
        skill: p.skill,
        state: isUnderstood(p) ? "understood" : "learning",
        comesBack: isDue(p, today) ? "due now" : p.due === NEVER ? "never" : p.due,
        last: { on: p.lastOn, ...p.last },
      })),
    );
  }

  /** The names and where each stands, in a few lines. */
  practiceNow(): string {
    const all = this.#store.practice(this.#spaceId);
    const today = this.#store.today();
    const named = (name: string, some: Practice[]) =>
      some.length
        ? [
            `- ${name}: ${some
              .slice(0, 25)
              .map((p) => p.skill)
              .join("; ")}${some.length > 25 ? `; and ${some.length - 25} more` : ""}`,
          ]
        : [];
    const { due = [], later = [] } = Object.groupBy(all, (p) =>
      isDue(p, today) ? "due" : "later",
    );
    return [
      ...named("Due now", due),
      ...named(
        "Comes back later",
        later.filter((p) => !isUnderstood(p)),
      ),
      ...named("Understood", later.filter(isUnderstood)),
    ].join("\n");
  }

  /** The last review of a task with the work itself, to compare new work with. */
  async lastWork(taskId: string): Promise<{ text: string; pictures: Uint8Array[] }> {
    const last = this.#store.lastReview(this.#spaceId, taskId);
    if (!last) return { text: "This task was not reviewed before.", pictures: [] };
    const { turn, review } = last;
    const about = `Reviewed on ${turn.startedAt ? this.#store.localTime(turn.startedAt) : "a day that is not known"}: ${JSON.stringify(review)}\nTheir message: ${turn.question}`;
    try {
      const work = await this.#store.uploads(turn);
      return {
        text: [
          about,
          ...work.flatMap((w) => (w.kind === "text" ? `${w.name}:\n${w.text.slice(0, PAGE)}` : [])),
        ].join("\n\n"),
        pictures: work.flatMap((w) => (w.kind === "image" ? w.bytes : [])),
      };
    } catch {
      return { text: `${about}\nThe work itself can't be opened, so say so.`, pictures: [] };
    }
  }

  plans(): Plan[] {
    return this.#store.plans(this.#spaceId);
  }

  readPlan(id: string): string {
    const plan = this.#requirePlan(id);
    const days = this.#store.reviewDays(this.#spaceId);
    const stages = plan.stages.map((stage) => ({
      ...stage,
      tasks: stage.tasks.map((t) => ({
        ...t,
        updates: t.updates?.map(({ at, ...u }) => ({
          ...u,
          ...(at && this.dayOf(at) === u.day && { at: this.#store.momentOf(at) }),
        })),
        workedOn: this.#workedOn(t, days) ?? undefined,
      })),
    }));
    return JSON.stringify({ ...plan, stages, draft: !!plan.draft });
  }

  #workedOn(task: Task, reviewed: Map<string, string[]>) {
    return workedOn(task, reviewed.get(task.id) ?? [], (at) => this.#store.dayOf(at));
  }

  dayOf(moment: string): string {
    return this.#store.dayOf(moment);
  }

  /** Where the user is in each plan, in a few lines. */
  plansNow(): string {
    const days = this.#store.reviewDays(this.#spaceId);
    return this.plans()
      .map((plan) => this.#planNow(plan, days))
      .join("\n");
  }

  #planNow(plan: Plan, days: Map<string, string[]>): string {
    const now = currentStage(plan);
    const open = now?.tasks.slice(0, TASKS_TOLD) ?? [];
    // What has a day or waits matters before its stage comes up.
    const ahead = tasksOf(plan)
      .filter((t) => !t.done && (t.day || t.wait) && !open.includes(t))
      .slice(0, TASKS_TOLD);
    const say = (t: Task) => {
      const last = this.#store.lastReview(this.#spaceId, t.id);
      const worked = this.#workedOn(t, days);
      return [
        `  - ${t.done ? "[done]" : "[to do]"} ${t.title}, id ${t.id}`,
        ...(t.doneAt ? [`done on ${this.#store.localTime(t.doneAt)}`] : []),
        ...(t.day && !t.done ? [`by ${t.day}`] : []),
        ...(t.wait && !t.done ? [`waits until ${t.wait}`] : []),
        ...(last ? [`last review: ${last.review.result}`] : []),
        ...(worked && (!t.done || worked.from !== worked.to)
          ? [`worked on from ${worked.from} to ${worked.to}`]
          : []),
      ].join(", ");
    };
    return [
      `- "${plan.goal}", id ${plan.id}, ${plan.learning ? "for learning" : "a project"}${plan.draft ? ". This is a draft. The user has not accepted it yet" : ""}`,
      `  - Stages: ${plan.stages.map((s) => `${s.name || "one list"} ${s.tasks.filter((t) => t.done).length}/${s.tasks.length}`).join(", ")}`,
      ...(now
        ? [`  - Now: ${now.name || "the list"}`, ...open.map(say)]
        : ["  - Everything is done."]),
      ...(ahead.length ? ["  - Later, with a day or waiting:", ...ahead.map(say)] : []),
    ].join("\n");
  }

  organize(moves: { ids: string[]; folder: string }[]): string {
    for (const id of moves.flatMap((m) => m.ids)) this.#requireHere(id);
    for (const { ids, folder } of moves) {
      this.#onStep({ kind: "organize", detail: folder });
      this.#store.moveSources(this.#spaceId, ids, folder);
    }
    return this.outline();
  }

  /** The folder that is meant, in lower case. An old one can have a slash in its own name. */
  #folder(written: string): string {
    const name = written.trim().toLowerCase();
    return this.#store.sources(this.#spaceId).some((s) => s.folder?.toLowerCase() === name)
      ? name
      : (tidyFolder(name) ?? "");
  }

  /** What is in an inner folder keeps it, unless the new place is an inner folder itself. */
  moveFolders(moves: { from: string; to: string }[]): string {
    for (const { from, to } of moves) {
      const start = this.#folder(from);
      const goal = tidyFolder(to);
      const inside = this.#store
        .sources(this.#spaceId)
        .filter((s) => isInFolder(s.folder?.toLowerCase() ?? null, start));
      if (!goal || !inside.length) throw new Error(`There is no folder "${from}".`);
      this.#onStep({ kind: "organize", detail: goal });
      for (const [folder, held] of Map.groupBy(inside, (s) => s.folder!)) {
        const keepsInner = goal === topFolder(goal) && start === topFolder(start);
        this.#store.moveSources(
          this.#spaceId,
          held.map((s) => s.id),
          keepsInner ? goal + folder.slice(start.length) : goal,
        );
      }
    }
    return this.outline();
  }

  /** A source keeps one name in every space that uses it. */
  rename(names: { id: string; title: string }[]): string {
    for (const { id } of names) this.#requireHere(id);
    for (const { id, title } of names) {
      this.#onStep({ kind: "organize", detail: title });
      this.#store.rename(id, title);
      this.shown.set(id, this.#requireHere(id));
    }
    return "Renamed. The user sees them under their new names.";
  }

  /** `asked` is true when the user wants their own labels changed too. */
  setLabels(changes: { ids: string[]; labels: string[] }[], asked = false): string {
    for (const id of changes.flatMap((c) => c.ids)) this.#requireHere(id);
    let kept = false;
    for (const { ids, labels } of changes) {
      this.#onStep({ kind: "organize", detail: labels.join(", ") });
      if (asked) this.#store.setLabelsForUser(this.#spaceId, ids, labels);
      else kept = this.#store.setLabels(this.#spaceId, ids, labels) || kept;
    }
    return [
      ...(kept
        ? [
            "Some sources keep labels the user chose, or stay without ones they took off. Change those only when the user asks for it, with userAsked.",
          ]
        : []),
      this.outline(),
    ].join("\n");
  }

  /** The folders with their sizes, and what still needs one. */
  outline(): string {
    const sources = this.#store.sources(this.#spaceId);
    const folders = Map.groupBy(sources, (s) => s.folder);
    const loose = folders.get(null) ?? [];
    folders.delete(null);
    const tops = Map.groupBy(
      [...folders].flatMap(([, inside]) => inside),
      (s) => topFolder(s.folder!),
    );
    const waiting = this.#store.inbox(this.#spaceId).length;
    const labels = [
      ...Map.groupBy(
        sources.flatMap((s) => s.labels),
        (l) => l,
      ),
    ];
    return [
      ...(labels.length
        ? [`- Labels: ${labels.map(([name, all]) => `${name} ${all.length}`).join(", ")}`]
        : []),
      ...(waiting ? [`- Waiting in the inbox: ${waiting}`] : []),
      ...[...tops].flatMap(([top, inside]) => {
        const inner = [...folders].filter(([name]) => name !== top && isInFolder(name, top));
        const direct = folders.get(top)?.length ?? 0;
        return [
          `- ${top}: ${inside.length}${inner.length ? `, ${direct} of them not in an inner folder` : ""}`,
          ...inner.map(([name, all]) => `  - ${name}: ${all.length}`),
        ];
      }),
      ...this.#crowded(tops, folders, sources.length),
      ...loose.map((s) => `- Not in a folder: "${s.title}", id ${s.id}`),
    ].join("\n");
  }

  /** A folder around all the others sorts nothing. Learning spaces group by lessons, own work and notes instead. */
  #crowded(tops: Map<string, Source[]>, folders: Map<string | null, Source[]>, all: number) {
    if (this.#store.space(this.#spaceId)?.purpose === "learn" || all < CROWDED_FROM) return [];
    return [...tops].flatMap(([top, inside]) => {
      const inner = [...folders.keys()].filter((name) => name !== top && isInFolder(name, top));
      return inner.length > 1 && inside.length >= all * NEARLY_ALL
        ? [`- "${top}" holds nearly everything, ${inside.length} of ${all}, so it sorts nothing.`]
        : [];
    });
  }

  show(ids: string[]): string {
    const sources = ids.map((id) => this.#require(id));
    for (const source of sources) this.shown.set(source.id, source);
    return "The user will see these as cards under your answer.";
  }

  /** Puts a card under the answer. */
  card(card: Card): string {
    const wrong = problem(
      card,
      (id, number) => {
        const source = this.#store.source(this.#spaceId, id);
        return (
          !!source && (number ? hasPicture(source, number) : source.hasImage && !source.cardId)
        );
      },
      (character) => !!strokesOf(character),
    );
    if (wrong) throw new Error(wrong);
    const id = this.#onCard(card);
    if (card.kind === "exercises")
      return `The user answers these under your message. Write one short sentence above them, and do not give answers away. You get a message when there is something for you to judge. Card id: ${id}`;
    return card.kind === "questions"
      ? "The user sees the questions under your answer and replies in the next message. Write one short sentence, or what a skill asks for, and stop."
      : `The user will see this under your answer. Do not repeat what is in it. Card id: ${id}`;
  }

  #require(id: string): Source {
    const source = this.#store.source(this.#spaceId, id);
    if (!source) throw new Error(`No source with id ${id}. Use search_library to get ids.`);
    return source;
  }

  #requireHere(id: string): Source {
    const source = this.#require(id);
    if (!source.here)
      throw new Error(`"${source.title}" is not in this library. Call add_to_library first.`);
    return source;
  }
}
