import type { AuthFlowManager, SecurityFlowInterruption } from "../security/index.js";
import type { PublicSession, RequestContext, User } from "./types.js";

export const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

export interface SessionIssuerOptions {
  ttlMs?: number;
}

export interface AuthResult {
  status: "authenticated";
  user: User;
  session: PublicSession;
  token: string;
}

export type AuthFlowResult = AuthResult | SecurityFlowInterruption;

export interface AuthMethodStartInput {
  flowId?: string;
  context?: RequestContext;
  metadata?: Record<string, unknown>;
}

export interface AuthMethodCompleteInput extends AuthMethodStartInput {
  payload: Record<string, unknown>;
}

export type AuthMethodStartResult = AuthFlowResult;
export type AuthMethodCompleteResult = AuthFlowResult;

export interface AuthMethodProvider<TInput extends AuthMethodStartInput = AuthMethodStartInput> {
  name: string;
  action: string;
  start(input: TInput): Promise<AuthFlowResult>;
  complete?(input: AuthMethodCompleteInput): Promise<AuthFlowResult>;
}

export interface AuthFlowStartInput extends AuthMethodStartInput {
  method: string;
  payload: Record<string, unknown>;
}

export interface AuthFlowCompleteInput extends AuthMethodCompleteInput {
  method: string;
}

export interface AuthFlowHandler {
  action: string;
  start(input: AuthFlowStartInput): Promise<AuthFlowResult>;
  complete(input: AuthFlowCompleteInput): Promise<AuthFlowResult>;
}

export interface CredentialVerifyInput {
  user: User;
  credential: unknown;
  secret: string;
  context?: RequestContext;
}

export interface CredentialVerifyResult {
  valid: boolean;
  reason?: string;
}

export interface CredentialVerifier {
  type: string;
  verify(input: CredentialVerifyInput): Promise<CredentialVerifyResult>;
}

export interface SessionIssueInput {
  subject?: { type: string; id: string };
  user?: User;
  context?: RequestContext;
  metadata?: Record<string, unknown>;
}

export interface SessionIssueResult extends AuthResult {}

export interface SessionIssuer {
  issue(input: SessionIssueInput): Promise<SessionIssueResult>;
  revoke(input: SessionRevokeInput): Promise<PublicSession>;
}

export interface SessionRevokeInput {
  actorId: string;
  sessionId: string;
}

export interface AccountLinkingPolicyInput {
  provider: string;
  providerUserId: string;
  subject?: { type: string; id: string };
  profile?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export type AccountLinkingPolicyDecision =
  | { effect: "allow" }
  | { effect: "deny"; reason: string; message?: string };

export interface AccountLinkingPolicy {
  evaluate(input: AccountLinkingPolicyInput): Promise<AccountLinkingPolicyDecision>;
}

export interface PasswordRegisterInput extends AuthMethodStartInput {
  email: string;
  username: string;
  displayName: string;
  password: string;
  avatarUrl?: string;
}

export interface PasswordLoginInput extends AuthMethodStartInput {
  email: string;
  password: string;
}

export interface PasskeyLoginStartInput extends AuthMethodStartInput {}

export interface PasskeyLoginCompleteInput extends AuthMethodStartInput {
  flowId: string;
  credentialId: string;
  payload: unknown;
}

export interface PasskeyLoginDependencies {
  flowManager: AuthFlowManager;
}
