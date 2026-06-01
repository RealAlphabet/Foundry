import { randomUUID } from "node:crypto";
import type {
  AuthFlow,
  AuthFlowManager,
  CompleteAuthFlowChallengeInput,
  CreateAuthFlowInput
} from "./auth-flow.js";
import type { SecurityAction } from "./security-types.js";

export interface MemoryAuthFlowManagerOptions {
  defaultMaxAttempts?: number;
  defaultConflictStrategy?: "reuse" | "replace";
}

export class MemoryAuthFlowManager implements AuthFlowManager {
  private readonly flows = new Map<string, AuthFlow>();

  constructor(private readonly options: MemoryAuthFlowManagerOptions = {}) {}

  async create(input: CreateAuthFlowInput): Promise<AuthFlow> {
    const now = new Date();
    const strategy = input.conflictStrategy ?? this.options.defaultConflictStrategy;

    if (strategy) {
      const existing = this.findActive(input.action, input.subjectKey, now);

      if (existing && strategy === "reuse") {
        return existing;
      }

      if (existing) {
        await this.cancelActive(input.action, input.subjectKey);
      }
    }

    const flow: AuthFlow = {
      id: randomUUID(),
      action: input.action,
      subjectKey: input.subjectKey,
      status: "pending",
      challenges: input.challenges,
      completedChallenges: [],
      attempts: 0,
      maxAttempts: input.maxAttempts ?? this.options.defaultMaxAttempts ?? 5,
      createdAt: now.toISOString(),
      expiresAt: input.expiresAt,
      context: input.context
    };

    this.flows.set(flow.id, flow);
    return flow;
  }

  async get(flowId: string, now = new Date()): Promise<AuthFlow | null> {
    const flow = this.flows.get(flowId);
    if (!flow) {
      return null;
    }

    if (
      (flow.status === "pending" || flow.status === "completed") &&
      flow.expiresAt <= now.toISOString()
    ) {
      const expired = { ...flow, status: "expired" as const };
      this.flows.set(flow.id, expired);
      return null;
    }

    return flow.status === "pending" || flow.status === "completed" ? flow : null;
  }

  async listActive(action: SecurityAction, subjectKey: string, now = new Date()): Promise<AuthFlow[]> {
    const active: AuthFlow[] = [];

    for (const flow of this.flows.values()) {
      const current = await this.get(flow.id, now);
      if (current?.action === action && current.subjectKey === subjectKey) {
        active.push(current);
      }
    }

    return active.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  }

  async completeChallenge(input: CompleteAuthFlowChallengeInput): Promise<AuthFlow> {
    const flow = await this.get(input.flowId);
    if (!flow) {
      throw new Error("Auth flow not found");
    }

    if (flow.status === "completed") {
      return flow;
    }

    const completedChallenges = [
      ...flow.completedChallenges.filter(
        (challenge) =>
          challenge.type !== input.challenge.type ||
          challenge.provider !== input.challenge.provider ||
          challenge.name !== input.challenge.name
      ),
      input.challenge
    ];
    const completed =
      flow.challenges.length > 0 &&
      flow.challenges.every((challenge) =>
        completedChallenges.some((completedChallenge) =>
          challengeMatchesCompleted(challenge, completedChallenge)
        )
      );

    const updated: AuthFlow = {
      ...flow,
      completedChallenges,
      status: completed ? "completed" : "pending",
      completedAt: completed ? input.challenge.completedAt : undefined
    };

    this.flows.set(updated.id, updated);
    return updated;
  }

  async recordFailedAttempt(flowId: string, now = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, now);
    if (!flow || flow.status !== "pending") {
      return null;
    }

    const attempts = flow.attempts + 1;
    const updated: AuthFlow = {
      ...flow,
      attempts,
      status: attempts >= flow.maxAttempts ? "cancelled" : flow.status
    };
    this.flows.set(updated.id, updated);
    return updated.status === "pending" ? updated : null;
  }

  async consume(flowId: string, now = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, now);
    if (!flow) {
      return null;
    }

    const consumed: AuthFlow = {
      ...flow,
      status: "consumed"
    };
    this.flows.set(consumed.id, consumed);
    return consumed;
  }

  async cancel(flowId: string): Promise<void> {
    const flow = this.flows.get(flowId);
    if (flow && (flow.status === "pending" || flow.status === "completed")) {
      this.flows.set(flow.id, { ...flow, status: "cancelled" });
    }
  }

  async cancelActive(action: SecurityAction, subjectKey: string): Promise<void> {
    for (const flow of this.flows.values()) {
      if (
        flow.action === action &&
        flow.subjectKey === subjectKey &&
        (flow.status === "pending" || flow.status === "completed")
      ) {
        this.flows.set(flow.id, { ...flow, status: "cancelled" });
      }
    }
  }

  private findActive(action: SecurityAction, subjectKey: string, now: Date): AuthFlow | null {
    for (const flow of this.flows.values()) {
      if (
        flow.action === action &&
        flow.subjectKey === subjectKey &&
        (flow.status === "pending" || flow.status === "completed") &&
        flow.expiresAt > now.toISOString()
      ) {
        return flow;
      }
    }

    return null;
  }
}

function challengeMatchesCompleted(
  challenge: { type: string; provider?: string; name?: string },
  completed: { type: string; provider?: string; name?: string }
): boolean {
  return (
    challenge.type === completed.type &&
    challenge.provider === completed.provider &&
    challenge.name === completed.name
  );
}
