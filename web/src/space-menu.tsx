import { useState } from "react";
import { BriefcaseIcon } from "@phosphor-icons/react/dist/csr/Briefcase";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { ExamIcon } from "@phosphor-icons/react/dist/csr/Exam";
import { RepeatIcon } from "@phosphor-icons/react/dist/csr/Repeat";
import { ScalesIcon } from "@phosphor-icons/react/dist/csr/Scales";
import { SquaresFourIcon } from "@phosphor-icons/react/dist/csr/SquaresFour";
import { ChatCenteredTextIcon } from "@phosphor-icons/react/dist/csr/ChatCenteredText";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PathIcon } from "@phosphor-icons/react/dist/csr/Path";
import { TableIcon } from "@phosphor-icons/react/dist/csr/Table";
import { TargetIcon } from "@phosphor-icons/react/dist/csr/Target";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UserCircleIcon } from "@phosphor-icons/react/dist/csr/UserCircle";
import { PURPOSE_TEXT, SPACE_PURPOSES, type SpacePurpose } from "../../shared/space-purpose.ts";
import { KEEP_DELETED_DAYS, type Space } from "../../shared/types.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** What is needed less often than the plans, the usage and the library. */
export function SpaceMenu({
  space,
  purpose,
  onPurpose,
  onProfile,
  onRules,
  onRepeats,
  due,
  onPractice,
  onPlans,
  onFeedback,
  onTables,
  onJobs,
  onOverview,
  onGo,
  onDelete,
  describe,
}: {
  space: Space;
  purpose: SpacePurpose;
  onPurpose: (purpose: SpacePurpose) => void;
  onProfile: () => void;
  onRules: () => void;
  onRepeats: () => void;
  /** How many things are due for practice. */
  due: number;
  onPractice: () => void;
  onPlans: () => void;
  onFeedback: () => void;
  onTables: () => void;
  /** Missing in a space that does not look for jobs. */
  onJobs?: () => void;
  onOverview: () => void;
  /** Opens the list that reaches everything. */
  onGo: () => void;
  onDelete: () => Promise<void>;
  describe: (error: unknown) => string;
}) {
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger iconOnly aria-label="More">
          <DotsThreeIcon weight="bold" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem icon={<MagnifyingGlassIcon />} onClick={onGo}>
            Go to anything
          </DropdownMenuItem>
          <DropdownMenuItem icon={<SquaresFourIcon />} onClick={onOverview}>
            All spaces
          </DropdownMenuItem>
          <DropdownMenuItem icon={<ExamIcon />} onClick={onPractice}>
            {due ? `Practice, ${due}` : "Practice"}
          </DropdownMenuItem>
          <DropdownMenuItem icon={<RepeatIcon />} onClick={onRepeats}>
            Repeats
          </DropdownMenuItem>
          <DropdownMenuItem icon={<PathIcon />} onClick={onPlans}>
            Plans
          </DropdownMenuItem>
          <DropdownMenuItem icon={<ChatCenteredTextIcon />} onClick={onFeedback}>
            Feedback
          </DropdownMenuItem>
          <DropdownMenuItem icon={<TableIcon />} onClick={onTables}>
            Tables
          </DropdownMenuItem>
          {onJobs && (
            <DropdownMenuItem icon={<BriefcaseIcon />} onClick={onJobs}>
              Jobs
            </DropdownMenuItem>
          )}
          <DropdownMenuItem icon={<UserCircleIcon />} onClick={onProfile}>
            About you
          </DropdownMenuItem>
          <DropdownMenuItem icon={<ScalesIcon />} onClick={onRules}>
            Rules
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger icon={<TargetIcon />} label="Purpose">
              {`Purpose: ${PURPOSE_TEXT[purpose].name}`}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={purpose}
                onValueChange={(next: SpacePurpose) => next !== purpose && onPurpose(next)}
              >
                {SPACE_PURPOSES.map((p) => (
                  <DropdownMenuRadioItem
                    key={p}
                    value={p}
                    closeOnClick
                    description={PURPOSE_TEXT[p].what}
                  >
                    {PURPOSE_TEXT[p].name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem icon={<TrashIcon />} variant="danger" onClick={() => setDeleting(true)}>
            Delete space
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent tone="danger" icon={<TrashIcon />}>
          <AlertDialogTitle>{`Delete ${space.name}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {`Its chat, library and plans go too. You can restore it for ${KEEP_DELETED_DAYS} days.`}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onAction={onDelete} errorMessage={describe}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
