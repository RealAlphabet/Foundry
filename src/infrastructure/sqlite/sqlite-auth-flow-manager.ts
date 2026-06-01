import { randomUUID } from "node:crypto";
import type { Database as SQLiteDatabase } from "better-sqlite3";
import type {
  AuthFlow,
  AuthFlowManager,
  CompleteAuthFlowChallengeInput,
  CreateAuthFlowInput
} from "../../core/security/index.js";
import type { SecurityAction } from "../../core/security/index.js";

type AuthFlowRow = {
  id: string;
  action: string;
  subject_key: string;
  status: AuthFlow["status"];
  challenges_json: string;
  completed_challenges_json: string;
  attempts: number;
  max_attempts: number;
  context_json: string;
  created_at: string;
  expires_at: string;
  completed_at: string | null;
};

export class SQLiteAuthFlowManager implements AuthFlowManager {
  constructor(private readonly db: SQLiteDatabase) {}

  async create(input: CreateAuthFlowInput): Promise<AuthFlow> {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db.prepare(`
      INSERT INTO auth_flows (
        id, action, subject_key, status, challenges_json, completed_challenges_json,
        attempts, max_attempts, context_json, created_at, expires_at, completed_at
      )
      VALUES (
        @id, @action, @subjectKey, 'pending', @challengesJson, '[]',
        0, @maxAttempts, @contextJson, @createdAt, @expiresAt, NULL
      )
    `).run({
      id,
      action: input.action,
      subjectKey: input.subjectKey,
      challengesJson: JSON.stringify(input.challenges),
      maxAttempts: input.maxAttempts ?? 5,
      contextJson: JSON.stringify(input.context),
      createdAt: now,
      expiresAt: input.expiresAt
    });
    return this.getExisting(id) as AuthFlow;
  }

  async get(flowId: string, now = new Date()): Promise<AuthFlow | null> {
    const row = this.db.prepare("SELECT * FROM auth_flows WHERE id = ?").get(flowId) as AuthFlowRow | undefined;
    if (!row) return null;

    if ((row.status === "pending" || row.status === "completed") && row.expires_at <= now.toISOString()) {
      this.db.prepare("UPDATE auth_flows SET status = 'expired' WHERE id = ?").run(flowId);
      return null;
    }

    if (row.status !== "pending" && row.status !== "completed") {
      return null;
    }

    return mapAuthFlow(row);
  }

  async listActive(action: SecurityAction, subjectKey: string, now = new Date()): Promise<AuthFlow[]> {
    const rows = this.db.prepare(`
      SELECT * FROM auth_flows
      WHERE action = ? AND subject_key = ? AND status IN ('pending', 'completed') AND expires_at > ?
      ORDER BY created_at ASC
    `).all(action, subjectKey, now.toISOString()) as AuthFlowRow[];
    return rows.map(mapAuthFlow);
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
      completedChallenges.some(
        (completedChallenge) => challengeMatchesCompleted(challenge, completedChallenge)
      )
    );

    this.db.prepare(`
      UPDATE auth_flows
      SET completed_challenges_json = @completedChallengesJson,
          status = @status,
          completed_at = @completedAt
      WHERE id = @id
    `).run({
      id: flow.id,
      completedChallengesJson: JSON.stringify(completedChallenges),
      status: completed ? "completed" : "pending",
      completedAt: completed ? input.challenge.completedAt : null
    });

    return this.getExisting(flow.id) as AuthFlow;
  }

  async recordFailedAttempt(flowId: string, now = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, now);
    if (!flow || flow.status !== "pending") return null;
    const attempts = flow.attempts + 1;
    const status = attempts >= flow.maxAttempts ? "cancelled" : flow.status;
    this.db.prepare("UPDATE auth_flows SET attempts = ?, status = ? WHERE id = ?").run(attempts, status, flowId);
    return status === "pending" ? this.get(flowId, now) : null;
  }

  async consume(flowId: string, now = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, now);
    if (!flow) return null;
    this.db.prepare("UPDATE auth_flows SET status = 'consumed' WHERE id = ?").run(flowId);
    return { ...flow, status: "consumed" };
  }

  async cancel(flowId: string): Promise<void> {
    this.db.prepare(`
      UPDATE auth_flows SET status = 'cancelled'
      WHERE id = ? AND status IN ('pending', 'completed')
    `).run(flowId);
  }

  async cancelActive(action: SecurityAction, subjectKey: string): Promise<void> {
    this.db.prepare(`
      UPDATE auth_flows SET status = 'cancelled'
      WHERE action = ? AND subject_key = ? AND status IN ('pending', 'completed')
    `).run(action, subjectKey);
  }

  private getExisting(flowId: string): AuthFlow | null {
    const row = this.db.prepare("SELECT * FROM auth_flows WHERE id = ?").get(flowId) as AuthFlowRow | undefined;
    return row ? mapAuthFlow(row) : null;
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

function mapAuthFlow(row: AuthFlowRow): AuthFlow {
  return {
    id: row.id,
    action: row.action,
    subjectKey: row.subject_key,
    status: row.status,
    challenges: JSON.parse(row.challenges_json),
    completedChallenges: JSON.parse(row.completed_challenges_json),
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    completedAt: row.completed_at ?? undefined,
    context: JSON.parse(row.context_json)
  };
}
