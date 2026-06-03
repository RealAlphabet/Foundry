export interface FoundationClientOptions {
  baseUrl: string;
  token?: string;
  fetch?: typeof fetch;
}

export interface ClientUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientSession {
  id: string;
  userId: string;
  userAgent?: string;
  ipAddress?: string;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
}

export interface AuthResponse {
  status: "authenticated";
  user: ClientUser;
  session: ClientSession;
  token: string;
}

export type SecurityChallenge =
  | {
      type: "captcha";
      provider: string;
      siteKey?: string;
      payload?: Record<string, unknown>;
    }
  | {
      type: "totp";
      payload?: Record<string, unknown>;
    }
  | {
      type: "backup_code";
      payload?: Record<string, unknown>;
    }
  | {
      type: "passkey";
      payload: Record<string, unknown>;
    }
  | {
      type: "custom";
      name: string;
      payload?: Record<string, unknown>;
    };

export interface ChallengeRequiredResponse {
  status: "challenge_required";
  flowId: string;
  challenges: SecurityChallenge[];
  expiresAt: string;
}

export interface BlockedResponse {
  status: "blocked";
  reason: string;
  message?: string;
  retryAfterSeconds?: number;
}

export type AuthFlowResponse = AuthResponse | ChallengeRequiredResponse | BlockedResponse;

export interface CompleteChallengeInput {
  type: SecurityChallenge["type"];
  token?: string;
  provider?: string;
  name?: string;
  payload?: unknown;
}

export interface CompleteChallengeCompletedResponse {
  status: "completed";
  flowId: string;
  flowStatus: "pending" | "completed" | "consumed" | "cancelled" | "expired";
  completedChallenges: Array<{
    type: SecurityChallenge["type"];
    provider?: string;
    name?: string;
    completedAt: string;
  }>;
}

export type CompleteChallengeResponse = CompleteChallengeCompletedResponse | BlockedResponse;

export interface OAuthAuthorizationStart {
  authorizationUrl: string;
  state: string;
  expiresAt: string;
}

export interface OAuthConnection {
  id: string;
  subject: { type: string; id: string };
  providerKey: string;
  providerType: string;
  providerUserId: string;
  loginEnabled: boolean;
  scopes: string[];
  createdAt: string;
}

export interface BackupCodeMetadata {
  remaining: number;
  createdAt?: string;
  lastUsedAt?: string;
}

export interface RegenerateBackupCodesResponse {
  codes: string[];
  metadata: BackupCodeMetadata;
}

export interface PublicPasskey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface RegisterPasskeyInput {
  credentialId: string;
  name: string;
  publicKey: string;
  counter?: number;
  transports?: string[];
}

export interface CompletePasskeyLoginInput {
  flowId: string;
  credentialId: string;
  payload: unknown;
}
