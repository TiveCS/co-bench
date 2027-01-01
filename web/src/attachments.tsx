import type { Attachment, Turn } from "../../shared/types.ts";
import { FileThumbnail } from "@/components/ui/file-thumbnail";
import { Lightbox, LightboxTrigger } from "@/components/ui/lightbox";
import { api } from "./api.ts";

/** Two rows of three. The rest is a press away. */
const MOST_TILES = 6;

export const hasImage = (
  a: Attachment,
): a is Attachment & { image: NonNullable<Attachment["image"]> } => a.image !== null;

/** Several pictures sent together stay together. A press shows each one whole. */
function PictureGroup({ names }: { names: string[] }) {
  const columns = names.length === 2 || names.length === 4 ? 2 : 3;
  const shown = names.slice(0, MOST_TILES);
  const more = names.length - shown.length;
  return (
    <fieldset
      aria-label={`${names.length} pictures`}
      className={`grid w-[85%] gap-1 self-end overflow-hidden rounded-xl ${columns === 2 ? "max-w-[300px] grid-cols-2" : "max-w-[380px] grid-cols-3"}`}
    >
      {shown.map((name, i) => {
        const last = more > 0 && i === shown.length - 1;
        return (
          <div key={i} className="relative">
            <LightboxTrigger
              index={i}
              className="aspect-square w-full rounded-sm"
              // Faces are usually in the upper part, so that part stays when the tile cuts a tall picture.
              imgClassName="object-[50%_20%]"
              {...(last && { "aria-label": `View ${name} and ${more} more` })}
            />
            {last && (
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 grid place-items-center rounded-sm bg-black/60 text-[20px] font-medium text-white"
              >
                +{more}
              </span>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

function Recording({ name, mime, src }: { name: string; mime: string; src: string }) {
  const Player = mime.startsWith("video/") ? "video" : "audio";
  return (
    <figure className="flex w-[340px] max-w-[85%] min-w-0 flex-col gap-1.5 self-end">
      <Player
        controls
        preload="metadata"
        src={src}
        aria-label={name}
        className={Player === "video" ? "max-h-72 w-full rounded-xl bg-black" : "w-full"}
      />
      <figcaption className="truncate text-end text-[14px] text-fg-2">{name}</figcaption>
    </figure>
  );
}

export function Attachments({ turn }: { turn: Turn }) {
  const images = turn.attachments.filter(hasImage);
  const recordings = turn.attachments.filter((a) => a.mime);
  const files = turn.attachments.filter((a) => !hasImage(a) && !a.mime);
  return (
    <>
      {!!images.length && (
        <Lightbox
          images={images.map((a) => ({ src: api.attachment(turn, a), alt: a.name, ...a.image }))}
        >
          {images.length === 1 ? (
            <LightboxTrigger
              index={0}
              className="max-w-[85%] self-end rounded-xl"
              imgClassName="max-h-60 w-auto max-w-full object-contain!"
            />
          ) : (
            <PictureGroup names={images.map((a) => a.name)} />
          )}
        </Lightbox>
      )}
      {recordings.map((a) => (
        <Recording key={a.id} name={a.name} mime={a.mime!} src={api.attachment(turn, a)} />
      ))}
      {files.map((a) => (
        <FileThumbnail
          key={a.id}
          name={a.name}
          size={a.size}
          href={api.attachment(turn, a)}
          className="w-72 max-w-[85%] self-end"
        />
      ))}
    </>
  );
}
