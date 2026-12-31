import type {
  AccountInfo,
  ModelInfo,
  Query,
  SDKResultMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type { Account, ModelOption, PlanLimit, Tokens } from "../shared/types.ts";

type PlanUsage = Awaited<
  ReturnType<Query["usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET"]>
>;
type RateLimits = NonNullable<PlanUsage["rate_limits"]>;
type Window = NonNullable<RateLimits["five_hour"]>;

/** Only the limits Claude gave a number for. A model can be reported twice, and its newer entry wins. */
export function planLimits(limits: RateLimits): PlanLimit[] {
  const windows: [string, Window | null | undefined][] = [
    ["5 hours", limits.five_hour],
    ["Week", limits.seven_day],
    ["Week, Opus only", limits.seven_day_opus],
    ["Week, Sonnet only", limits.seven_day_sonnet],
    ...(limits.model_scoped ?? []).map((m): [string, Window] => [
      `Week, ${m.display_name} only`,
      m,
    ]),
  ];
  const known = new Map<string, PlanLimit>();
  for (const [label, window] of windows) {
    if (typeof window?.utilization !== "number") continue;
    known.set(label, {
      label,
      usedPercent: Math.round(window.utilization),
      resetsAt: window.resets_at,
    });
  }
  return [...known.values()];
}

/** The SDK marks its usage call as experimental, so losing it must only empty the meters. */
export async function readAccount(run: Query, info: AccountInfo, plan: string): Promise<Account> {
  let limits: RateLimits | null = null;
  try {
    limits =
      (await run.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()).rate_limits ?? null;
  } catch (error) {
    console.error("Claude did not report the plan's limits.", error);
  }
  return {
    provider: "Claude",
    email: info.email ?? null,
    organization: info.organization ?? null,
    plan,
    limits: limits && planLimits(limits),
    extraUsage: limits?.extra_usage?.is_enabled ?? null,
  };
}

/** The names and prices come from Claude Code. Prices are left out because a plan does not pay per token. */
export const modelOptions = (models: ModelInfo[]): ModelOption[] =>
  models.map((m) => ({
    id: m.value,
    name: m.displayName.replace(" (recommended)", ""),
    description: m.description
      .split(" · ")
      .filter((part) => !part.includes("$"))
      .join(" · "),
    efforts: m.supportedEffortLevels ?? [],
  }));

/** Uses `usage` and not `modelUsage`, which also counts earlier answers when a conversation continues. */
export function answerTokens({ usage }: Pick<SDKResultMessage, "usage">): Tokens {
  const cached = usage.cache_read_input_tokens;
  return {
    read: usage.input_tokens + usage.cache_creation_input_tokens + cached,
    cached,
    written: usage.output_tokens,
  };
}
