import type { DataStore, JsonValue } from "foundry-data";
import type {
  AuthFlow,
  AuthFlowManager,
  CompleteAuthFlowChallengeInput,
  CreateAuthFlowInput,
  SecurityAction
} from "../../../security/index.js";
import { authFlowEntity } from "../../../entities.js";
import { mapAuthFlowRecord } from "../mappers.js";
import { challengeMatchesCompleted, now } from "../repository-utils.js";

export class DataAuthFlowManager implements AuthFlowManager {
  constructor(private readonly data: DataStore) {}

  async create(input: CreateAuthFlowInput): Promise<AuthFlow> {
    const record = await this.data.repo(authFlowEntity).create({
      action: input.action,
      subjectKey: input.subjectKey,
      status: "pending",
      challenges: input.challenges as unknown as string[],
      completedChallenges: [],
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 5,
      contextJson: input.context as Record<string, JsonValue>,
      metadata: null,
      createdAt: now(),
      expiresAt: input.expiresAt,
      completedAt: null
    });
    return mapAuthFlowRecord(record);
  }

  async get(flowId: string, timestamp = new Date()): Promise<AuthFlow | null> {
    const record = await this.data.repo(authFlowEntity).findById(flowId);
    if (!record) return null;
    if ((record.status === "pending" || record.status === "completed") && record.expiresAt <= timestamp.toISOString()) {
      await this.data.repo(authFlowEntity).update(flowId, { status: "expired" });
      return null;
    }
    if (record.status !== "pending" && record.status !== "completed") {
      return null;
    }
    return mapAuthFlowRecord(record);
  }

  async listActive(action: SecurityAction, subjectKey: string, timestamp = new Date()): Promise<AuthFlow[]> {
    const records = await this.data.repo(authFlowEntity).list({
      where: {
        action,
        subjectKey,
        status: { in: ["pending", "completed"] },
        expiresAt: { gt: timestamp.toISOString() }
      },
      orderBy: [{ field: "createdAt", direction: "asc" }]
    });
    return records.map(mapAuthFlowRecord);
  }

  async completeChallenge(input: CompleteAuthFlowChallengeInput): Promise<AuthFlow> {
    const flow = await this.get(input.flowId);
    if (!flow) throw new Error("Auth flow not found");
    if (flow.status === "completed") return flow;

    const completedChallenges = [
      ...flow.completedChallenges.filter(
        (challenge) =>
          challenge.type !== input.challenge.type ||
          challenge.provider !== input.challenge.provider ||
          challenge.name !== input.challenge.name
      ),
      input.challenge
    ];
    const completed = flow.challenges.every((challenge) =>
      completedChallenges.some((completedChallenge) => challengeMatchesCompleted(challenge, completedChallenge))
    );
    const record = await this.data.repo(authFlowEntity).update(flow.id, {
      completedChallenges: completedChallenges as unknown as string[],
      status: completed ? "completed" : "pending",
      completedAt: completed ? input.challenge.completedAt : null
    });
    return mapAuthFlowRecord(record);
  }

  async recordFailedAttempt(flowId: string, timestamp = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, timestamp);
    if (!flow || flow.status !== "pending") return null;
    const attempts = flow.attempts + 1;
    const status = attempts >= flow.maxAttempts ? "cancelled" : flow.status;
    await this.data.repo(authFlowEntity).update(flowId, { attempts, status });
    return status === "pending" ? this.get(flowId, timestamp) : null;
  }

  async consume(flowId: string, timestamp = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, timestamp);
    if (!flow) return null;
    await this.data.repo(authFlowEntity).update(flowId, { status: "consumed" });
    return { ...flow, status: "consumed" };
  }

  async cancel(flowId: string): Promise<void> {
    const flow = await this.get(flowId);
    if (flow) await this.data.repo(authFlowEntity).update(flowId, { status: "cancelled" });
  }

  async cancelActive(action: SecurityAction, subjectKey: string): Promise<void> {
    const active = await this.listActive(action, subjectKey);
    for (const flow of active) {
      await this.data.repo(authFlowEntity).update(flow.id, { status: "cancelled" });
    }
  }
}

