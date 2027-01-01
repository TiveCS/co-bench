import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { Button } from "@/components/ui/button";

/** Where you are, and the way back. The name is part of the button, because an arrow alone is hard to hit. */
export function BackTitle({
  to,
  onBack,
  children,
}: {
  /** Where it leads, for a screen reader. */
  to: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      className="-ml-2 h-10! max-w-full min-w-0 text-[17px]! font-medium text-fg!"
      leadingIcon={<ArrowLeftIcon size={20} />}
      onClick={onBack}
    >
      <span className="block truncate">
        <span className="sr-only">{`${to}, `}</span>
        {children}
      </span>
    </Button>
  );
}
