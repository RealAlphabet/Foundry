import { defineEntity, field } from "foundry-data";

export const oauth2ConnectionEntity = defineEntity("oauth2.connection", {
  collection: "oauth2_connections",
  fields: {
    id: field.id(),
    subject: field.subjectRef().indexed(),
    providerKey: field.text().indexed(),
    providerType: field.text().indexed(),
    providerUserId: field.text().indexed(),
    accessTokenEncrypted: field.encryptedText(),
    refreshTokenEncrypted: field.encryptedText().nullable(),
    loginEnabled: field.boolean(),
    scopes: field.json<string[]>(),
    createdAt: field.datetime(),
    updatedAt: field.datetime().nullable(),
    disabledAt: field.datetime().nullable()
  },
  indexes: [["subject"], ["providerKey", "providerUserId"], ["providerType"]]
});

export const oauth2AuthorizationFlowEntity = defineEntity("oauth2.authorization_flow", {
  collection: "oauth2_authorization_flows",
  fields: {
    id: field.id(),
    stateHash: field.text().unique(),
    providerKey: field.text().indexed(),
    kind: field.enumOf(["link", "login"] as const).indexed(),
    actorId: field.text().nullable().indexed(),
    subjectKey: field.text().indexed(),
    redirectUri: field.text(),
    scopes: field.json<string[]>(),
    codeVerifierEncrypted: field.encryptedText(),
    createdAt: field.datetime(),
    expiresAt: field.datetime().indexed(),
    consumedAt: field.datetime().nullable().indexed()
  },
  indexes: [["providerKey", "kind"], ["subjectKey"]]
});

export const oauth2DataEntities = [oauth2ConnectionEntity, oauth2AuthorizationFlowEntity] as const;
