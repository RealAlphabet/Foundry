import { defineEntity, field } from "foundry-data";

export const oauth2ConnectionEntity = defineEntity("oauth2.connection", {
  collection: "oauth2_connections",
  fields: {
    id: field.id(),
    userId: field.text().indexed(),
    provider: field.text().indexed(),
    providerUserId: field.text().indexed(),
    accessTokenEncrypted: field.encryptedText(),
    refreshTokenEncrypted: field.encryptedText().nullable(),
    scopes: field.json<string[]>(),
    createdAt: field.datetime(),
    updatedAt: field.datetime().nullable(),
    disabledAt: field.datetime().nullable()
  },
  indexes: [["userId"], ["provider", "providerUserId"]]
});

export const oauth2DataEntities = [oauth2ConnectionEntity] as const;
