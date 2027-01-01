import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { QuestionIcon } from "@phosphor-icons/react/dist/csr/Question";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { XCircleIcon } from "@phosphor-icons/react/dist/csr/XCircle";
import { useState } from "react";
import { type Claim, FOUND, type Found, linkTo } from "../../shared/claims.ts";
import { AnimateHeight } from "@/components/ui/animate-height";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const LOOK = {
  yes: { Icon: CheckCircleIcon, color: "text-success" },
  partly: { Icon: WarningCircleIcon, color: "text-warning" },
  no: { Icon: XCircleIcon, color: "text-danger" },
  unread: { Icon: QuestionIcon, color: "text-fg-2" },
} satisfies Record<Found, unknown>;

export function ClaimsBadge({ claims }: { claims: Claim[] }) {
  const good = claims.filter((c) => c.found === "yes").length;
  return (
    <Badge tone={good === claims.length ? "success" : "warning"}>
      {`${good} of ${claims.length} found`}
    </Badge>
  );
}

/** What needs a second look stands open. The proof for the rest is one press away. */
export function ClaimList({
  claims,
  openSource,
}: {
  claims: Claim[];
  openSource?: (id: string) => (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const good = claims.filter((c) => c.found === "yes");
  const rest = claims.filter((c) => c.found !== "yes");
  return (
    <div className="flex flex-col gap-4">
      {!!rest.length && <List claims={rest} openSource={openSource} />}
      {!!good.length && (
        <>
          <Button className="self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide the proof" : `Show the proof for ${good.length}`}
          </Button>
          <AnimateHeight>{open && <List claims={good} openSource={openSource} />}</AnimateHeight>
        </>
      )}
    </div>
  );
}

const List = ({ claims, openSource }: React.ComponentProps<typeof ClaimList>) => (
  <ul className="flex flex-col gap-5">
    {claims.map((claim) => (
      <Row key={claim.n} claim={claim} openSource={openSource} />
    ))}
  </ul>
);

function Row({
  claim,
  openSource,
}: { claim: Claim } & Pick<React.ComponentProps<typeof ClaimList>, "openSource">) {
  const { text, found, words, why, page, sourceId } = claim;
  const { Icon, color } = LOOK[found];
  const link = linkTo(claim);
  const open = sourceId ? openSource?.(sourceId) : undefined;
  return (
    <li className="flex gap-2.5">
      <Icon size={20} weight="fill" aria-hidden className={`mt-0.5 shrink-0 ${color}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 break-words [overflow-wrap:anywhere]">
        <p className="text-[16px] leading-6">{text}</p>
        {words && (
          <blockquote className="border-s-2 border-line-2 ps-3 text-[15px] leading-6 text-fg-2">
            {words}
          </blockquote>
        )}
        <p className={found === "yes" ? "sr-only" : "text-[14px] leading-5"}>
          {[FOUND[found], why].filter(Boolean).join(". ")}
        </p>
        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="flex max-w-full items-center gap-1.5 self-start rounded py-0.5 text-[14px] leading-5 text-accent-ink underline underline-offset-3"
          >
            <span className="truncate">{page}</span>
            <ArrowSquareOutIcon size={14} aria-hidden className="shrink-0" />
          </a>
        ) : open ? (
          <Button size="sm" className="max-w-full self-start" onClick={open}>
            {page}
          </Button>
        ) : (
          <p className="text-[14px] leading-5 text-fg-2">{page}</p>
        )}
      </div>
    </li>
  );
}
