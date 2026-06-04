import type { PolicyChallenge, PolicyContext, PolicyDecision, PolicyDefinition } from "./types.js";

export function definePolicy<TConfig = unknown, TContext extends PolicyContext = PolicyContext>(
  name: string,
  definition: Omit<PolicyDefinition<TContext, TConfig>, "name">
): PolicyDefinition<TContext, TConfig> {
  return { name, ...definition };
}

export function allow(metadata?: Record<string, unknown>): PolicyDecision {
  return metadata ? { effect: "allow", metadata } : { effect: "allow" };
}

export function deny(input: {
  reason: string;
  message?: string;
  publicMessage?: string;
  retryAfterSeconds?: number;
  metadata?: Record<string, unknown>;
}): PolicyDecision {
  return { effect: "deny", ...input };
}

export function challenge(input: {
  challenge?: PolicyChallenge;
  challenges?: PolicyChallenge[];
  flowId: string;
  expiresAt: string;
  metadata?: Record<string, unknown>;
}): PolicyDecision {
  return { effect: "challenge", ...input };
}
