export type SecurityAction =
  | "auth.register"
  | "auth.login.password"
  | "auth.session.revoke"
  | "auth.flow.create"
  | "auth.flow.complete"
  | "auth.flow.complete:captcha"
  | "auth.flow.complete:totp"
  | "auth.flow.complete:backup_code"
  | "auth.flow.complete:passkey"
  | "security.totp.setup"
  | "security.totp.disable"
  | "security.passkeys.register"
  | "security.passkeys.delete"
  | "security.backupCodes.regenerate"
  | (string & {});

export type SecurityChallenge =
  | CaptchaSecurityChallenge
  | TotpSecurityChallenge
  | BackupCodeSecurityChallenge
  | PasskeySecurityChallenge
  | CustomSecurityChallenge;

export interface CaptchaSecurityChallenge {
  type: "captcha";
  provider: string;
  siteKey?: string;
  payload?: Record<string, unknown>;
}

export interface TotpSecurityChallenge {
  type: "totp";
  payload?: Record<string, unknown>;
}

export interface BackupCodeSecurityChallenge {
  type: "backup_code";
  payload?: Record<string, unknown>;
}

export interface PasskeySecurityChallenge {
  type: "passkey";
  payload: Record<string, unknown>;
}

export interface CustomSecurityChallenge {
  type: "custom";
  name: string;
  payload?: Record<string, unknown>;
}

export type SecurityDecision =
  | { effect: "allow" }
  | {
      effect: "deny";
      reason: string;
      message?: string;
      retryAfterSeconds?: number;
    }
  | {
      effect: "challenge";
      challenge?: SecurityChallenge;
      challenges?: SecurityChallenge[];
      flowId?: string;
      expiresAt?: string;
    };

export interface SecurityContext {
  action: SecurityAction;
  flowId?: string;
  subjectKey?: string;
  subject?: { type: string; id: string };
  actor?: { type: string; id: string };
  actorId?: string;
  sessionId?: string;
  userId?: string;
  email?: string;
  ipAddress?: string;
  userAgent?: string;
  target?: SecurityTarget;
  request?: SecurityRequest;
  flow?: SecurityFlow;
  completedChallenges: CompletedSecurityChallenge[];
  metadata: Record<string, unknown>;
  now: Date;
}

export interface SecurityContextInput {
  flowId?: string;
  subjectKey?: string;
  subject?: { type: string; id: string };
  actor?: { type: string; id: string };
  actorId?: string;
  sessionId?: string;
  userId?: string;
  email?: string;
  ipAddress?: string;
  userAgent?: string;
  target?: SecurityTarget;
  request?: SecurityRequest;
  payload?: unknown;
  metadata?: Record<string, unknown>;
}

export interface SecurityTarget {
  type: string;
  id?: string;
}

export interface SecurityRequest {
  method?: string;
  path?: string;
  route?: string;
}

export interface SecurityCheck {
  name: string;
  evaluate(context: SecurityContext): Promise<SecurityDecision> | SecurityDecision;
}

export type SecurityPolicyMap = Partial<Record<SecurityAction, SecurityCheck[]>> &
  Record<string, SecurityCheck[] | undefined>;

export interface ChallengeRequiredResult {
  status: "challenge_required";
  flowId: string;
  challenges: SecurityChallenge[];
  expiresAt: string;
}

export interface BlockedResult {
  status: "blocked";
  reason: string;
  message?: string;
  retryAfterSeconds?: number;
}

export type SecurityFlowInterruption = ChallengeRequiredResult | BlockedResult;

export type SecurityFlowStatus = "pending" | "completed" | "consumed" | "cancelled" | "expired";
export type FlowConflictStrategy = "reuse" | "replace";

export interface CompletedSecurityChallenge {
  type: SecurityChallenge["type"];
  provider?: string;
  name?: string;
  completedAt: string;
}

export interface SecurityFlow {
  id: string;
  action: SecurityAction;
  subjectKey: string;
  status: SecurityFlowStatus;
  challenges: SecurityChallenge[];
  completedChallenges: CompletedSecurityChallenge[];
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  expiresAt: string;
  completedAt?: string;
  context: SecurityContextInput;
}

export interface CreateSecurityFlowInput {
  action: SecurityAction;
  subjectKey: string;
  challenges: SecurityChallenge[];
  context: SecurityContextInput;
  expiresAt: string;
  maxAttempts?: number;
  conflictStrategy?: FlowConflictStrategy;
}

export interface CompleteSecurityFlowChallengeInput {
  flowId: string;
  challenge: CompletedSecurityChallenge;
}

export interface SecurityFlowManager {
  create(input: CreateSecurityFlowInput): Promise<SecurityFlow>;
  get(flowId: string, now?: Date): Promise<SecurityFlow | null>;
  listActive(action: SecurityAction, subjectKey: string, now?: Date): Promise<SecurityFlow[]>;
  completeChallenge(input: CompleteSecurityFlowChallengeInput): Promise<SecurityFlow>;
  recordFailedAttempt(flowId: string, now?: Date): Promise<SecurityFlow | null>;
  consume(flowId: string, now?: Date): Promise<SecurityFlow | null>;
  cancel(flowId: string): Promise<void>;
  cancelActive(action: SecurityAction, subjectKey: string): Promise<void>;
}

export type AuthFlow = SecurityFlow;
export type AuthFlowManager = SecurityFlowManager;
export type AuthFlowStatus = SecurityFlowStatus;
export type CreateAuthFlowInput = CreateSecurityFlowInput;
export type CompleteAuthFlowChallengeInput = CompleteSecurityFlowChallengeInput;
