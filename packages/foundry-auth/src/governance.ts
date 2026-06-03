import type { GovernanceResourceDescriptor } from "foundry-governance";
import {
  authBackupCodeEntity,
  authPasskeyEntity,
  authSessionEntity,
  authTotpSecretEntity,
  authUserEntity
} from "./entities.js";

export const authGovernanceResources: GovernanceResourceDescriptor[] = [
  {
    key: "auth.user",
    module: "foundry-auth",
    displayName: "User",
    source: { type: "data.entity", entity: authUserEntity },
    fields: {
      id: { read: true },
      email: { read: true, pii: true },
      username: { read: true, pii: true },
      displayName: { read: true, update: true, pii: true },
      avatarUrl: { read: true, update: true, pii: true },
      createdAt: { read: true },
      updatedAt: { read: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["displayName", "avatarUrl"] }],
    privacy: {
      piiFields: ["email", "username", "displayName", "avatarUrl"]
    }
  },
  {
    key: "auth.session",
    module: "foundry-auth",
    displayName: "Session",
    source: { type: "data.entity", entity: authSessionEntity },
    fields: {
      id: { read: true },
      userId: { read: true, subjectRef: true },
      tokenHash: { read: false },
      ipAddress: { read: true, pii: true },
      userAgent: { read: true, pii: true },
      createdAt: { read: true },
      expiresAt: { read: true },
      revokedAt: { read: true }
    },
    mutations: [{ type: "runtime.action", action: "auth.session.revoke" }],
    privacy: {
      subjectRefs: [{ field: "userId", subjectType: "user", onExport: "include", onAnonymize: "delete", onDelete: "delete" }],
      piiFields: ["ipAddress", "userAgent"]
    }
  },
  {
    key: "auth.passkey",
    module: "foundry-auth",
    displayName: "Passkey",
    source: { type: "data.entity", entity: authPasskeyEntity },
    fields: {
      id: { read: true },
      userId: { read: true, subjectRef: true },
      credentialId: { read: false },
      publicKey: { read: false },
      name: { read: true, pii: true },
      transports: { read: true },
      createdAt: { read: true },
      lastUsedAt: { read: true },
      disabledAt: { read: true }
    },
    mutations: [{ type: "runtime.action", action: "security.passkeys.delete" }],
    privacy: {
      subjectRefs: [{ field: "userId", subjectType: "user", onExport: "include", onAnonymize: "delete", onDelete: "delete" }],
      piiFields: ["name"]
    }
  },
  {
    key: "auth.totp_secret",
    module: "foundry-auth",
    displayName: "TOTP Secret",
    source: { type: "data.entity", entity: authTotpSecretEntity },
    fields: {
      id: { read: true },
      userId: { read: true, subjectRef: true },
      secretEncrypted: { read: false, encrypted: true },
      label: { read: true, pii: true },
      enabledAt: { read: true },
      createdAt: { read: true }
    },
    mutations: [{ type: "runtime.action", action: "security.totp.disable" }],
    privacy: {
      subjectRefs: [{ field: "userId", subjectType: "user", onExport: "include", onAnonymize: "delete", onDelete: "delete" }],
      piiFields: ["label"]
    }
  },
  {
    key: "auth.backup_code",
    module: "foundry-auth",
    displayName: "Backup Code",
    source: { type: "data.entity", entity: authBackupCodeEntity },
    fields: {
      id: { read: true },
      userId: { read: true, subjectRef: true },
      codeHash: { read: false },
      createdAt: { read: true },
      usedAt: { read: true },
      revokedAt: { read: true }
    },
    mutations: [{ type: "runtime.action", action: "security.backupCodes.regenerate" }],
    privacy: {
      subjectRefs: [{ field: "userId", subjectType: "user", onExport: "include", onAnonymize: "delete", onDelete: "delete" }]
    }
  }
];
