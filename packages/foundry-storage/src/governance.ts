import type { GovernanceResourceDescriptor } from "foundry-governance";
import {
  storageBucketEntity,
  storageObjectEntity,
  storageUploadSessionEntity
} from "./infrastructure/data/entities.js";

const moduleName = "foundry-storage";

const subjectPrivacy = (field: string, onDelete: "delete" | "retain" | "delete_or_reassign" | "manual_review_required") => ({
  field,
  onExport: "include" as const,
  onAnonymize: "replace_with_tombstone" as const,
  onDelete
});

export const storageGovernanceResources: GovernanceResourceDescriptor[] = [
  {
    key: "storage.bucket",
    module: moduleName,
    displayName: "Storage Bucket",
    source: { type: "data.entity", entity: storageBucketEntity },
    fields: {
      key: { read: true, update: false },
      owner: { read: true, update: false, subjectRef: true },
      visibility: { read: true, update: true },
      uploadPolicyJson: { read: true, update: true },
      metadataJson: { read: true, update: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["visibility", "uploadPolicyJson", "metadataJson"] }],
    privacy: { subjectRefs: [subjectPrivacy("owner", "manual_review_required")] }
  },
  {
    key: "storage.object",
    module: moduleName,
    displayName: "Storage Object",
    source: { type: "data.entity", entity: storageObjectEntity },
    fields: {
      bucketId: { read: true, update: false },
      owner: { read: true, update: false, subjectRef: true },
      key: { read: true, update: false },
      provider: { read: true, update: false },
      providerKey: { read: false, update: false },
      metadataJson: { read: true, update: true }
    },
    mutations: [{ type: "data.patch", allowedFields: ["metadataJson"] }],
    transitions: [
      {
        key: "delete",
        mutation: { type: "runtime.action", action: "storage.object.delete" }
      }
    ],
    privacy: { subjectRefs: [subjectPrivacy("owner", "delete_or_reassign")] },
    metrics: [
      {
        key: "storage.objects.total",
        source: { type: "observability.diagnostics", provider: "foundry-storage" },
        result: { type: "number", unit: "objects" }
      }
    ]
  },
  {
    key: "storage.upload_session",
    module: moduleName,
    displayName: "Storage Upload Session",
    source: { type: "data.entity", entity: storageUploadSessionEntity },
    fields: {
      subject: { read: true, update: false, subjectRef: true },
      bucketId: { read: true, update: false },
      objectKey: { read: true, update: false },
      status: { read: true, update: false },
      providerSessionJson: { read: false, update: false }
    },
    mutations: [{ type: "readonly", reason: "Upload sessions are controlled by upload actions." }],
    privacy: { subjectRefs: [subjectPrivacy("subject", "delete")] },
    metrics: [
      {
        key: "storage.upload_sessions.active",
        source: { type: "observability.diagnostics", provider: "foundry-storage" },
        result: { type: "number", unit: "sessions" }
      }
    ]
  }
];
