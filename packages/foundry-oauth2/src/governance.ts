import type { GovernanceResourceDescriptor } from "foundry-governance";
import { oauth2AuthorizationFlowEntity, oauth2ConnectionEntity } from "./entities.js";

export const oauth2GovernanceResources: GovernanceResourceDescriptor[] = [
  {
    key: "oauth2.connection",
    module: "foundry-oauth2",
    displayName: "OAuth2 Connection",
    source: { type: "data.entity", entity: oauth2ConnectionEntity },
    fields: {
      id: { read: true },
      subject: { read: true, subjectRef: true },
      providerKey: { read: true },
      providerType: { read: true },
      providerUserId: { read: true, pii: true },
      accessTokenEncrypted: { read: false, encrypted: true, pii: true },
      refreshTokenEncrypted: { read: false, encrypted: true, pii: true },
      loginEnabled: { read: true },
      scopes: { read: true },
      createdAt: { read: true },
      updatedAt: { read: true },
      disabledAt: { read: true }
    },
    mutations: [
      { type: "runtime.action", action: "oauth2.connection.disconnect" },
      { type: "runtime.action", action: "oauth2.connection.refresh" }
    ],
    privacy: {
      subjectRefs: [{ field: "subject", onExport: "include", onAnonymize: "delete", onDelete: "delete" }],
      piiFields: ["providerUserId", "accessTokenEncrypted", "refreshTokenEncrypted"]
    }
  },
  {
    key: "oauth2.authorization_flow",
    module: "foundry-oauth2",
    displayName: "OAuth2 Authorization Flow",
    source: { type: "data.entity", entity: oauth2AuthorizationFlowEntity },
    fields: {
      id: { read: true },
      stateHash: { read: false },
      providerKey: { read: true },
      kind: { read: true },
      actorId: { read: true, subjectRef: true },
      subjectKey: { read: true },
      redirectUri: { read: true, pii: true },
      scopes: { read: true },
      codeVerifierEncrypted: { read: false, encrypted: true },
      createdAt: { read: true },
      expiresAt: { read: true },
      consumedAt: { read: true }
    },
    mutations: [{ type: "readonly", reason: "OAuth2 flows are audit/security artifacts." }],
    privacy: {
      subjectRefs: [{ field: "actorId", subjectType: "user", onExport: "include", onAnonymize: "delete", onDelete: "delete" }],
      piiFields: ["redirectUri"]
    }
  }
];
