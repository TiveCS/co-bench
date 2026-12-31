import { useCallback, useEffect, useState } from "react";
import type { Session } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { PasswordField } from "@/components/ui/password-field";
import { access, api } from "./api.ts";
import { Arrive } from "./arrive.tsx";

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

/** Shows the app only to someone who is signed in. The server checks every request by itself, too. */
export function Gate({ children }: { children: (signOut?: () => void) => React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const check = useCallback(() => api.session().then(setSession, (e) => setError(message(e))), []);
  useEffect(() => {
    access.onSignedOut = () => setSession({ locked: true, signedIn: false });
    void check();
  }, [check]);

  if (error)
    return (
      <div className="mx-auto max-w-[680px] p-4">
        <Callout
          tone="danger"
          action={
            <Button
              size="sm"
              onClick={() => {
                setError(null);
                void check();
              }}
            >
              Try again
            </Button>
          }
        >
          {error}
        </Callout>
      </div>
    );
  if (!session) return null;
  if (!session.signedIn) return <SignIn onDone={() => void check()} />;
  const signOut = async () => {
    await api.signOut();
    // What was typed here stays private. The reload also clears what the page still holds.
    localStorage.clear();
    location.reload();
  };
  return children(
    session.locked ? () => void signOut().catch((e) => setError(message(e))) : undefined,
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const submit = async () => {
    if (!password) return setError("Type your password first.");
    setChecking(true);
    try {
      await api.signIn(password);
      onDone();
    } catch (e) {
      setError(message(e));
      setChecking(false);
    }
  };
  return (
    <main className="grid h-dvh place-items-center overflow-auto bg-page p-4 text-fg">
      <Arrive fresh className="w-full max-w-[320px]">
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h1 className="text-center text-[24px] font-medium">Co-Bench</h1>
          {/* Password managers save a password together with a name. */}
          <input hidden readOnly name="username" autoComplete="username" value="co-bench" />
          <PasswordField
            autoFocus
            size="lg"
            label="Password"
            value={password}
            onValueChange={(next) => {
              setPassword(next);
              setError(null);
            }}
            error={error}
          />
          <Button type="submit" variant="primary" size="lg" loading={checking}>
            Sign in
          </Button>
        </form>
      </Arrive>
    </main>
  );
}
