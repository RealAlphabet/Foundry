import type { SecurityAction, SecurityChallenge, SecurityContextInput } from "./security-types.js";

export type AuthFlowStatus = "pending" | "completed" | "consumed" | "cancelled" | "expired";
export type FlowConflictStrategy = "reuse" | "replace";

export interface CompletedSecurityChallenge {
  type: SecurityChallenge["type"];
  provider?: string;
  name?: string;
  completedAt: string;
}

export interface AuthFlow {
  id: string;
  action: SecurityAction;
  subjectKey: string;
  status: AuthFlowStatus;
  challenges: SecurityChallenge[];
  completedChallenges: CompletedSecurityChallenge[];
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  expiresAt: string;
  completedAt?: string;
  context: SecurityContextInput;
}

export interface CreateAuthFlowInput {
  action: SecurityAction;
  subjectKey: string;
  challenges: SecurityChallenge[];
  context: SecurityContextInput;
  expiresAt: string;
  maxAttempts?: number;
  conflictStrategy?: FlowConflictStrategy;
}

export interface CompleteAuthFlowChallengeInput {
  flowId: string;
  challenge: CompletedSecurityChallenge;
}

export interface AuthFlowManager {
  create(input: CreateAuthFlowInput): Promise<AuthFlow>;
  get(flowId: string, now?: Date): Promise<AuthFlow | null>;
  listActive(action: SecurityAction, subjectKey: string, now?: Date): Promise<AuthFlow[]>;
  completeChallenge(input: CompleteAuthFlowChallengeInput): Promise<AuthFlow>;
  recordFailedAttempt(flowId: string, now?: Date): Promise<AuthFlow | null>;
  consume(flowId: string, now?: Date): Promise<AuthFlow | null>;
  cancel(flowId: string): Promise<void>;
  cancelActive(action: SecurityAction, subjectKey: string): Promise<void>;
}
