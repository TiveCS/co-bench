import type { Attachment, Turn } from "../../shared/types.ts";
import { FileThumbnail } from "@/components/ui/file-thumbnail";
import { Lightbox, LightboxTrigger } from "@/components/ui/lightbox";
import { api } from "./api.ts";

const isImage = (a: Attachment): a is Attachment & { image: NonNullable<Attachment["image"]> } =>
  a.image !== null;

export function Attachments({ turn }: { turn: Turn }) {
  const images = turn.attachments.filter(isImage);
  const files = turn.attachments.filter((a) => !isImage(a));
  return (
    <>
      {!!images.length && (
        <Lightbox
          images={images.map((a) => ({ src: api.attachment(turn, a), alt: a.name, ...a.image }))}
        >
          <div className="flex max-w-[85%] flex-wrap justify-end gap-2 self-end">
            {images.map((a, i) => (
              <LightboxTrigger
                key={a.id}
                index={i}
                className="overflow-hidden rounded-xl"
                imgClassName="max-h-60 w-auto max-w-full object-contain"
              />
            ))}
          </div>
        </Lightbox>
      )}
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
