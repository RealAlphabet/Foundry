import { defineEntity, field, type JsonValue } from "foundry-data";

export const authUserEntity = defineEntity("auth.user", {
  collection: "auth_users",
  fields: {
    id: field.id(),
    email: field.text().unique(),
    username: field.text().unique(),
    displayName: field.text(),
    avatarUrl: field.text().nullable(),
    createdAt: field.datetime(),
    updatedAt: field.datetime().nullable()
  },
  indexes: [["email"], ["username"]]
});

export const authPasswordCredentialEntity = defineEntity("auth.password_credential", {
  collection: "auth_password_credentials",
  fields: {
    id: field.id(),
    userId: field.text().unique(),
    passwordHash: field.text(),
    createdAt: field.datetime(),
    updatedAt: field.datetime().nullable()
  },
  indexes: [["userId"]]
});

export const authSessionEntity = defineEntity("auth.session", {
  collection: "auth_sessions",
  fields: {
    id: field.id(),
    userId: field.text().indexed(),
    tokenHash: field.text().unique(),
    ipAddress: field.text().nullable(),
    userAgent: field.text().nullable(),
    createdAt: field.datetime(),
    expiresAt: field.datetime().indexed(),
    revokedAt: field.datetime().nullable()
  },
  indexes: [["userId", "createdAt"], ["tokenHash"], ["expiresAt"]]
});

export const authTotpSecretEntity = defineEntity("auth.totp_secret", {
  collection: "auth_totp_secrets",
  fields: {
    id: field.id(),
    userId: field.text().unique(),
    secretEncrypted: field.encryptedText(),
    label: field.text().nullable(),
    enabledAt: field.datetime().nullable(),
    createdAt: field.datetime()
  },
  indexes: [["userId"]]
});

export const authPasskeyEntity = defineEntity("auth.passkey", {
  collection: "auth_passkeys",
  fields: {
    id: field.id(),
    userId: field.text().indexed(),
    credentialId: field.text().unique(),
    publicKey: field.text(),
    counter: field.integer(),
    name: field.text().nullable(),
    transports: field.json<string[]>().nullable(),
    createdAt: field.datetime(),
    lastUsedAt: field.datetime().nullable(),
    disabledAt: field.datetime().nullable()
  },
  indexes: [["userId"], ["credentialId"]]
});

export const authBackupCodeEntity = defineEntity("auth.backup_code", {
  collection: "auth_backup_codes",
  fields: {
    id: field.id(),
    userId: field.text().indexed(),
    codeHash: field.text().unique(),
    createdAt: field.datetime(),
    usedAt: field.datetime().nullable(),
    revokedAt: field.datetime().nullable()
  },
  indexes: [["userId"], ["codeHash"]]
});

export const authFlowEntity = defineEntity("auth.flow", {
  collection: "auth_flows",
  fields: {
    id: field.id(),
    action: field.text().indexed(),
    subjectKey: field.text().indexed(),
    status: field.enumOf(["pending", "completed", "consumed", "cancelled", "expired"]).indexed(),
    challenges: field.json<string[]>(),
    completedChallenges: field.json<string[]>(),
    attempts: field.integer(),
    maxAttempts: field.integer(),
    contextJson: field.json<Record<string, JsonValue>>(),
    metadata: field.json<Record<string, JsonValue>>().nullable(),
    createdAt: field.datetime(),
    expiresAt: field.datetime().indexed(),
    completedAt: field.datetime().nullable()
  },
  indexes: [["action", "subjectKey"], ["status", "expiresAt"]]
});

export const authRateLimitEntity = defineEntity("auth.rate_limit", {
  collection: "auth_rate_limits",
  fields: {
    id: field.id(),
    bucketKey: field.text().unique(),
    tokens: field.integer(),
    updatedAtMs: field.integer()
  },
  indexes: [["bucketKey"]]
});

export const authEventEntity = defineEntity("auth.event", {
  collection: "events",
  fields: {
    id: field.id(),
    actorId: field.text().nullable(),
    type: field.text().indexed(),
    payloadJson: field.json<JsonValue>(),
    createdAt: field.datetime()
  },
  indexes: [["actorId"], ["type"], ["createdAt"]]
});

export const authDataEntities = [
  authUserEntity,
  authPasswordCredentialEntity,
  authSessionEntity,
  authTotpSecretEntity,
  authPasskeyEntity,
  authBackupCodeEntity,
  authFlowEntity,
  authRateLimitEntity,
  authEventEntity
] as const;
