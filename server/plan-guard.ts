import type { AccountInfo, SDKRateLimitInfo } from "@anthropic-ai/claude-agent-sdk";
import { AgentError, LimitError } from "./agent.ts";

/**
 * Co-Bench only ever spends the user's Claude plan. Claude Code would silently prefer an API key, another
 * provider or another address when one is set, so none of those reach it. Neither do Co-Bench's own S3 keys.
 */
export function planOnlyEnv(env: Record<string, string | undefined>): Record<string, string> {
  const safe = (name: string) =>
    name === "CLAUDE_CONFIG_DIR" || !/^(ANTHROPIC|CLAUDE|CO_BENCH)/.test(name);
  return Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) =>
      value !== undefined && safe(name.toUpperCase()) ? [[name, value]] : [],
    ),
  );
}

/** The plan's name, or an error when the login is anything other than a Claude plan. */
export function requirePlan(account: AccountInfo): string {
  if (account.apiKeySource && account.apiKeySource !== "none")
    throw new AgentError(
      `Claude would use an API key (${account.apiKeySource}) and not your plan, so nothing was sent.`,
    );
  if (account.apiProvider && account.apiProvider !== "firstParty")
    throw new AgentError(
      "Claude is set to use a paid cloud provider and not your plan, so nothing was sent.",
    );
  if (!account.subscriptionType)
    throw new AgentError(
      "Claude is not signed in with your plan. Run `claude` in a terminal, type /login, then try again.",
    );
  return account.subscriptionType;
}

/** Stops the turn at the plan's limit. Paid extra usage is never an acceptable way to continue. */
export function requireWithinPlan(limit: SDKRateLimitInfo) {
  if (limit.isUsingOverage || limit.overageInUse || limit.rateLimitType === "overage") {
    throw new LimitError(
      "Your plan's limit is reached and Claude has started on paid extra usage, so this was stopped. Turn extra usage off in your Claude settings.",
      resetTime(limit.resetsAt),
    );
  }
  if (limit.status === "rejected")
    throw new LimitError(limitMessage(limit.resetsAt), resetTime(limit.resetsAt));
}

const resetTime = (seconds?: number) => (seconds ? new Date(seconds * 1000).toISOString() : null);

const limitMessage = (resetsAt?: number) => {
  const when = resetsAt
    ? new Date(resetsAt * 1000).toLocaleString(undefined, {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  return `Your Claude plan's limit is reached.${when ? ` It resets ${when}.` : ""}`;
};
