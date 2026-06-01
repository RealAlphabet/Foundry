import { randomUUID } from "node:crypto";
import type { Clock } from "../services/ports.js";
import { SystemClock } from "../services/ports.js";
import type {
  SecurityAction,
  SecurityContext,
  SecurityContextInput,
  SecurityDecision,
  SecurityFlowInterruption
} from "./security-types.js";
import { SecurityPolicyRegistry } from "./security-policy-registry.js";

const DEFAULT_CHALLENGE_TTL_MS = 1000 * 60 * 5;

export class SecurityService {
  constructor(
    private readonly registry = new SecurityPolicyRegistry(),
    private readonly clock: Clock = new SystemClock(),
    private readonly challengeTtlMs = DEFAULT_CHALLENGE_TTL_MS
  ) {}

  async evaluate(
    action: SecurityAction,
    input: SecurityContextInput = {}
  ): Promise<SecurityDecision> {
    const context = this.createContext(action, input);

    for (const check of this.registry.get(action)) {
      const decision = await check.evaluate(context);
      if (decision.effect !== "allow") {
        return this.normalizeDecision(decision);
      }
    }

    return { effect: "allow" };
  }

  async interruptIfNeeded(
    action: SecurityAction,
    input: SecurityContextInput = {}
  ): Promise<SecurityFlowInterruption | null> {
    const decision = await this.evaluate(action, input);

    if (decision.effect === "allow") {
      return null;
    }

    if (decision.effect === "deny") {
      return {
        status: "blocked",
        reason: decision.reason,
        message: decision.message,
        retryAfterSeconds: decision.retryAfterSeconds
      };
    }

    return {
      status: "challenge_required",
      flowId: decision.flowId ?? randomUUID(),
      challenges: [decision.challenge],
      expiresAt:
        decision.expiresAt ??
        new Date(this.clock.now().getTime() + this.challengeTtlMs).toISOString()
    };
  }

  private createContext(action: SecurityAction, input: SecurityContextInput): SecurityContext {
    return {
      action,
      actorId: input.actorId,
      sessionId: input.sessionId,
      userId: input.userId,
      email: input.email?.toLowerCase(),
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      metadata: input.metadata ?? {},
      now: this.clock.now()
    };
  }

  private normalizeDecision(decision: SecurityDecision): SecurityDecision {
    if (decision.effect !== "challenge") {
      return decision;
    }

    return {
      ...decision,
      flowId: decision.flowId ?? randomUUID(),
      expiresAt:
        decision.expiresAt ??
        new Date(this.clock.now().getTime() + this.challengeTtlMs).toISOString()
    };
  }
}
