import type { PcStatus } from "../../shared/types.ts";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { api } from "./api.ts";
import { timeText } from "./time.ts";

const videos = (n: number) => `${n} ${n === 1 ? "video" : "videos"}`;

/** Why videos still wait for their transcript, and the way to go on at once. */
function told({ state, waiting, seenAt, nextAt, problem }: PcStatus) {
  const wait = `${videos(waiting)} ${waiting === 1 ? "waits" : "wait"} for a transcript.`;
  switch (state) {
    case "checking":
      return { title: "Checking your PC", text: wait };
    case "away":
      return {
        title: "Your PC is not connected",
        text: `${wait} ${seenAt ? `Last connected ${timeText(seenAt)}.` : "It was not connected since Co-Bench started."}`,
      };
    case "fetching":
      return {
        title: "Your PC is connected",
        text: `Fetching transcripts, ${videos(waiting)} left.`,
      };
    case "resting":
      return {
        title: "YouTube wants a pause",
        text: `Your PC is connected. ${wait} Next try ${timeText(nextAt!)}.`,
      };
    case "failed":
      return {
        title: "Your PC is connected, but a transcript failed",
        text: `${wait} Co-Bench tries again within a minute.${problem ? ` ${problem}` : ""}`,
      };
    case "idle":
      return { title: "Your PC was not asked yet", text: `${wait} It starts within a minute.` };
  }
}

export function PcLine({ status }: { status: PcStatus }) {
  const { title, text } = told(status);
  const { state } = status;
  return (
    <output className="block">
      <Callout
        tone={state === "checking" || state === "fetching" || state === "idle" ? "note" : "warning"}
        title={title}
        className="wrap-anywhere"
        action={
          state !== "checking" &&
          state !== "fetching" && (
            <Button className="ml-2" onClick={() => void api.tryTranscripts()}>
              Try now
            </Button>
          )
        }
      >
        {text}
      </Callout>
    </output>
  );
}
