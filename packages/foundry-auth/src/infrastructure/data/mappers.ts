import type { EntityRecord } from "foundry-data";
import type { FoundationEvent } from "foundation-core";
import type {
  BackupCode,
  Passkey,
  PasswordCredential,
  Session,
  TotpSecret,
  User
} from "../../core/index.js";
import type { AuthFlow, RateLimitDecision } from "../../security/index.js";
import {
  authBackupCodeEntity,
  authEventEntity,
  authFlowEntity,
  authPasskeyEntity,
  authPasswordCredentialEntity,
  authRateLimitEntity,
  authSessionEntity,
  authTotpSecretEntity,
  authUserEntity
} from "../../entities.js";

export type PasswordCredentialRecord = EntityRecord<typeof authPasswordCredentialEntity>;
export type UserRecord = EntityRecord<typeof authUserEntity>;
export type SessionRecord = EntityRecord<typeof authSessionEntity>;
export type TotpSecretRecord = EntityRecord<typeof authTotpSecretEntity>;
export type PasskeyRecord = EntityRecord<typeof authPasskeyEntity>;
export type BackupCodeRecord = EntityRecord<typeof authBackupCodeEntity>;
export type EventRecord = EntityRecord<typeof authEventEntity>;
export type AuthFlowRecord = EntityRecord<typeof authFlowEntity>;
export type RateLimitRecord = EntityRecord<typeof authRateLimitEntity>;

export type PreviewDecision = RateLimitDecision & {
  key: string;
  tokensAfterConsume: number;
};

export function mapUserRecord(record: UserRecord): User {
  return {
    id: record.id,
    email: record.email,
    username: record.username,
    displayName: record.displayName,
    avatarUrl: record.avatarUrl ?? undefined,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt ?? record.createdAt
  };
}

export function mapSessionRecord(record: SessionRecord): Session {
  return {
    id: record.id,
    userId: record.userId,
    tokenHash: record.tokenHash,
    userAgent: record.userAgent ?? undefined,
    ipAddress: record.ipAddress ?? undefined,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt ?? undefined
  };
}

export function mapPasswordCredential(record: PasswordCredentialRecord): PasswordCredential {
  return {
    userId: record.userId,
    passwordHash: record.passwordHash,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt ?? record.createdAt
  };
}

export function mapEventRecord(record: EventRecord): FoundationEvent {
  return {
    id: record.id,
    actorId: record.actorId ?? undefined,
    type: record.type,
    payload: record.payloadJson,
    createdAt: record.createdAt
  };
}

export function mapTotpSecretRecord(record: TotpSecretRecord): TotpSecret {
  return {
    userId: record.userId,
    secretEncrypted: record.secretEncrypted,
    enabledAt: record.enabledAt ?? record.createdAt
  };
}

export function mapPasskeyRecord(record: PasskeyRecord): Passkey {
  return {
    id: record.id,
    userId: record.userId,
    credentialId: record.credentialId,
    publicKey: record.publicKey,
    counter: record.counter,
    name: record.name ?? "Passkey",
    transports: record.transports ?? [],
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt ?? undefined
  };
}

export function mapBackupCodeRecord(record: BackupCodeRecord): BackupCode {
  return {
    id: record.id,
    userId: record.userId,
    codeHash: record.codeHash,
    createdAt: record.createdAt,
    usedAt: record.usedAt ?? undefined,
    revokedAt: record.revokedAt ?? undefined
  };
}

export function mapAuthFlowRecord(record: AuthFlowRecord): AuthFlow {
  return {
    id: record.id,
    action: record.action,
    subjectKey: record.subjectKey,
    status: record.status,
    challenges: record.challenges as unknown as AuthFlow["challenges"],
    completedChallenges: record.completedChallenges as unknown as AuthFlow["completedChallenges"],
    attempts: record.attempts,
    maxAttempts: record.maxAttempts,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    completedAt: record.completedAt ?? undefined,
    context: record.contextJson as AuthFlow["context"]
  };
}

