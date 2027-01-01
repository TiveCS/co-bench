import { api } from "./api.ts";

/** A picture drawn by the agent runs as an image, so nothing inside it can act on the page. */
export const pictureOf = (
  spaceId: string,
  { drawing, sourceId, picture }: { drawing?: string; sourceId?: string; picture?: number },
) =>
  drawing
    ? `data:image/svg+xml,${encodeURIComponent(drawing)}`
    : sourceId && api.picture(spaceId, sourceId, picture);
