/** A folder inside another is kept with its parent: "Hands / Poses". The user can type it with or without the spaces. */
const SPLIT = " / ";
const LONGEST = 30;
export const MAX_FOLDER = LONGEST * 2 + SPLIT.length;

/** Null when there is no name left. Folders go one level deep, so a third name stays part of the second. */
export function tidyFolder(written: string): string | null {
  const [top, ...rest] = written
    .split("/")
    .map((name) => name.trim())
    .filter(Boolean);
  if (!top) return null;
  return [top, rest.join("/")]
    .map((name) => name.slice(0, LONGEST).trim())
    .filter(Boolean)
    .join(SPLIT);
}

export const topFolder = (folder: string) => folder.split(SPLIT)[0]!;

/** Its own name, without the folder it is in. */
export const folderName = (folder: string) => folder.split(SPLIT).at(-1)!;

/** Whether something in `folder` is also in `within`, directly or one level deeper. */
export const isInFolder = (folder: string | null, within: string) =>
  folder === within || !!folder?.startsWith(within + SPLIT);

export const MAX_LABEL = 30;
