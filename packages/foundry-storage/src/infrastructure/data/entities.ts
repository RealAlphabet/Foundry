import { defineEntity, field } from "foundry-data";

export const storageBucketEntity = defineEntity("storage.bucket", {
  collection: "storage_buckets",
  fields: {
    id: field.id(),
    key: field.text().unique(),
    owner: field.subjectRef().nullable().indexed(),
    visibility: field.enumOf(["private", "public"] as const).indexed(),
    uploadPolicyJson: field.json<Record<string, any>>().nullable(),
    metadataJson: field.json<Record<string, any>>(),
    createdAt: field.datetime().indexed(),
    updatedAt: field.datetime()
  },
  indexes: [["key"], ["owner"], ["visibility"], ["createdAt"]]
});

export const storageObjectEntity = defineEntity("storage.object", {
  collection: "storage_objects",
  fields: {
    id: field.id(),
    bucketId: field.text().indexed(),
    owner: field.subjectRef().indexed(),
    key: field.text().indexed(),
    size: field.integer(),
    contentType: field.text().nullable().indexed(),
    checksum: field.text().nullable(),
    provider: field.text().indexed(),
    providerKey: field.text().indexed(),
    metadataJson: field.json<Record<string, any>>(),
    createdAt: field.datetime().indexed(),
    deletedAt: field.datetime().nullable().indexed()
  },
  indexes: [["bucketId"], ["owner"], ["bucketId", "key"], ["provider", "providerKey"], ["deletedAt"], ["createdAt"]]
});

export const storageUploadSessionEntity = defineEntity("storage.upload_session", {
  collection: "storage_upload_sessions",
  fields: {
    id: field.id(),
    subject: field.subjectRef().indexed(),
    bucketId: field.text().indexed(),
    objectKey: field.text().indexed(),
    expectedSize: field.integer().nullable(),
    expectedContentType: field.text().nullable(),
    expectedChecksum: field.text().nullable(),
    status: field.enumOf(["pending", "completed", "expired", "aborted"] as const).indexed(),
    provider: field.text().indexed(),
    providerSessionJson: field.json<Record<string, any>>(),
    metadataJson: field.json<Record<string, any>>(),
    expiresAt: field.datetime().indexed(),
    createdAt: field.datetime().indexed(),
    completedAt: field.datetime().nullable()
  },
  indexes: [["subject"], ["bucketId"], ["status", "expiresAt"], ["createdAt"]]
});

export const storageDataEntities = [
  storageBucketEntity,
  storageObjectEntity,
  storageUploadSessionEntity
] as const;
