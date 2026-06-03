import type { RequestContext } from "../core/types.js";
import type { AuthFlow, CompletedSecurityChallenge } from "./auth-flow.js";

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
      challenge: SecurityChallenge;
      flowId?: string;
      expiresAt?: string;
    };

export interface SecurityContext extends RequestContext {
  action: SecurityAction;
  flowId?: string;
  subjectKey?: string;
  actorId?: string;
  sessionId?: string;
  userId?: string;
  email?: string;
  target?: SecurityTarget;
  request?: SecurityRequest;
  flow?: AuthFlow;
  completedChallenges: CompletedSecurityChallenge[];
  metadata: Record<string, unknown>;
  now: Date;
}

export interface SecurityContextInput extends RequestContext {
  flowId?: string;
  subjectKey?: string;
  subject?: { type: string; id: string };
  actor?: { type: string; id: string };
  actorId?: string;
  sessionId?: string;
  userId?: string;
  email?: string;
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
  evaluate(context: SecurityContext): Promise<SecurityDecision>;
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
