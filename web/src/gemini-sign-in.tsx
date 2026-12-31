import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { useEffect, useState } from "react";
import type { GeminiStatus } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api, message } from "./api.ts";

const KEY = "co-bench:signing-in";

/** Stays open after a reload, because a phone may drop this page while the user is at Google. */
export function useSigningIn() {
  const [open, setOpen] = useState(() => sessionStorage.getItem(KEY) === "yes");
  const change = (next: boolean) => {
    if (next) sessionStorage.setItem(KEY, "yes");
    else sessionStorage.removeItem(KEY);
    setOpen(next);
  };
  return [open, change] as const;
}

/** Everything between "no Gemini" and "Gemini answers": installing Google's program, then signing in. */
export function GeminiSignIn({
  gemini,
  open,
  onOpenChange,
  onCheck,
  onSignedIn,
}: {
  gemini: GeminiStatus | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCheck: () => Promise<unknown>;
  onSignedIn: (status: GeminiStatus) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent defaultWidth={440} maxWidth={640} resizable>
        <SheetHeader>
          <SheetTitle>Set up Gemini</SheetTitle>
        </SheetHeader>
        <SheetBody>
          <div className="flex flex-col gap-6 pb-6 text-[15px] leading-6">
            {!gemini && <p>Looking for Gemini.</p>}
            {gemini?.state === "ok" && (
              <p>Gemini is ready. Pick one of its models under the prompt box.</p>
            )}
            {gemini?.state === "missing" && (
              <>
                <p>{gemini.reason} Open a terminal there and run this once, then come back here.</p>
                <div className="flex items-start gap-2 rounded-lg border border-line-2 bg-raised p-3">
                  <code className="min-w-0 flex-1 font-mono text-[13px] leading-5 break-all">
                    {gemini.command}
                  </code>
                  <CopyButton value={gemini.command} />
                </div>
                <Check onCheck={onCheck} label="I installed it" />
              </>
            )}
            {gemini?.state === "failed" && (
              <>
                <p>{gemini.reason}</p>
                <Check onCheck={onCheck} label="Check again" />
              </>
            )}
            {gemini?.state === "signed-out" && open && <SignIn onSignedIn={onSignedIn} />}
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function Check({ onCheck, label }: { onCheck: () => Promise<unknown>; label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      className="self-start"
      loading={busy}
      onClick={() => {
        setBusy(true);
        void onCheck().finally(() => setBusy(false));
      }}
    >
      {label}
    </Button>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (status: GeminiStatus) => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let current = true;
    api.startGeminiSignIn().then(
      (started) => current && setLink(started.link),
      (e) => current && setError(message(e)),
    );
    return () => {
      current = false;
    };
  }, [tries]);
  /** A code works once, so a new try needs a new link too. */
  const again = () => {
    setLink(null);
    setCode("");
    setTries((n) => n + 1);
  };
  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await api.finishGeminiSignIn(code));
    } catch (e) {
      setError(message(e));
      again();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {error && (
        <Callout
          tone="danger"
          action={
            !link && (
              <Button
                size="sm"
                onClick={() => {
                  setError(null);
                  again();
                }}
              >
                Try again
              </Button>
            )
          }
        >
          {error}
        </Callout>
      )}
      <p>Gemini answers on your Google AI plan. Paid credits stay off.</p>
      <section className="flex flex-col items-start gap-3">
        <h3 className="font-medium">1. Sign in at Google</h3>
        <Button
          variant="primary"
          disabled={!link}
          leadingIcon={<ArrowSquareOutIcon size={16} />}
          onClick={() => link && window.open(link, "_blank", "noopener")}
        >
          Open Google
        </Button>
      </section>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim() && link && !busy) void finish();
        }}
      >
        <h3 className="font-medium">2. Paste the code Google shows</h3>
        <div className="flex items-center gap-2">
          <Input
            aria-label="Code from Google"
            placeholder="Code"
            value={code}
            onValueChange={setCode}
            readOnly={busy}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
          <Button type="submit" loading={busy} disabled={!code.trim() || !link}>
            Finish
          </Button>
        </div>
      </form>
    </>
  );
}
