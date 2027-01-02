import { useState } from "react";
import type { Subject } from "../../shared/types.ts";
import { useLeave } from "./go-anywhere.tsx";
import { AskAboutButton, AskAboutFrom } from "./subjects.tsx";
import { Lightbox, LightboxTrigger } from "@/components/ui/lightbox";
import {
  SnapCarousel,
  SnapCarouselCounter,
  SnapCarouselDots,
  SnapCarouselNext,
  SnapCarouselPrevious,
  SnapCarouselSlide,
  SnapCarouselViewport,
} from "@/components/ui/snap-carousel";

export type Shown = {
  src: string;
  alt: string;
  caption?: string;
  /** Left out when it is only known once the picture has loaded. */
  width?: number;
  height?: number;
  /** What the user asks about from the large view. */
  about?: Subject;
};

/** Dots are only useful while they can be counted at a glance. */
const MOST_DOTS = 8;
/** Pictures further away than this load when the user comes closer. A PDF can have hundreds of pages. */
const NEAR = 2;
/** The shape of a picture that has not loaded, until it has. */
const UNKNOWN = { width: 1200, height: 900 };

/** Pictures that open large on a tap, where the user swipes from one to the next. */
export function PictureViewer({
  pictures,
  index,
  onIndexChange,
  open: openFrom,
  onOpenChange,
  children,
}: {
  pictures: Shown[];
  index?: number;
  onIndexChange?: (index: number) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const [own, setOwn] = useState(false);
  const open = openFrom ?? own;
  const setOpen = onOpenChange ?? setOwn;
  useLeave(() => open && setOpen(false));
  // Pages of one PDF nearly always share a shape.
  const known = Object.values(sizes)[0] ?? UNKNOWN;
  return (
    <Lightbox
      index={index}
      onIndexChange={onIndexChange}
      open={open}
      onOpenChange={setOpen}
      renderAction={(at) => {
        const about = pictures[at]?.about;
        return (
          about && (
            <AskAboutFrom onLeave={() => setOpen(false)}>
              <AskAboutButton subjects={[about]} />
            </AskAboutFrom>
          )
        );
      }}
      images={pictures.map(({ src, alt, caption, width, height }) => ({
        src,
        alt,
        caption,
        ...(width && height ? { width, height } : (sizes[src] ?? known)),
      }))}
    >
      <div
        className="contents"
        onLoadCapture={({ target }) => {
          if (!(target instanceof HTMLImageElement) || !target.naturalWidth) return;
          const src = target.getAttribute("src")!;
          const size = { width: target.naturalWidth, height: target.naturalHeight };
          setSizes((before) => (before[src] ? before : { ...before, [src]: size }));
        }}
      >
        {children}
      </div>
    </Lightbox>
  );
}

/** One picture at a time, to swipe through. It fills the box around it. */
export function PictureCarousel({
  label,
  pictures,
  cover,
  at: atFrom,
  onAt,
}: {
  label: string;
  pictures: Shown[];
  /** Classes for the first picture, which can fill the box. The others are always shown whole. */
  cover?: string;
  /** Which one shows, for when something else can pick it too. */
  at?: number;
  onAt?: (at: number) => void;
}) {
  const [own, setOwn] = useState(0);
  const at = atFrom ?? own;
  const setAt = onAt ?? setOwn;
  const [large, setLarge] = useState(false);
  const many = pictures.length > 1;
  return (
    <PictureViewer
      pictures={pictures}
      index={at}
      onIndexChange={setAt}
      open={large}
      onOpenChange={setLarge}
    >
      <SnapCarousel
        label={label}
        page={at}
        // Behind the large view this only follows. Its own moves would pull a fast swipe back.
        onPageChange={(page) => !large && setAt(page)}
        className="h-full [--slide-gap:0px] [&_[data-carousel-slide]]:h-full"
      >
        {/* The track keeps the width of the box. Left alone it grows with its pictures, and so does every slide. */}
        <SnapCarouselViewport className="h-full [&>div]:h-full [&>div]:w-full">
          {pictures.map(({ src }, i) => (
            <SnapCarouselSlide key={src}>
              {Math.abs(i - at) <= NEAR && (
                <LightboxTrigger
                  index={i}
                  // Tab goes through the arrows, not through every picture out of sight.
                  tabIndex={i === at ? 0 : -1}
                  className="size-full rounded-none"
                  imgClassName={i === 0 && cover ? cover : "bg-white object-contain!"}
                />
              )}
            </SnapCarouselSlide>
          ))}
        </SnapCarouselViewport>
        {many && (
          <>
            <div className="pointer-events-none absolute inset-x-2 top-1/2 flex -translate-y-1/2 justify-between *:pointer-events-auto pointer-coarse:hidden">
              <SnapCarouselPrevious aria-label="Previous picture" />
              <SnapCarouselNext aria-label="Next picture" />
            </div>
            <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center rounded-full border border-line-2 bg-raised px-2 py-0.5">
              {pictures.length <= MOST_DOTS ? (
                <SnapCarouselDots />
              ) : (
                <SnapCarouselCounter className="px-1 text-[13px]!" />
              )}
            </div>
          </>
        )}
      </SnapCarousel>
    </PictureViewer>
  );
}
