import { StorageForbiddenError, StorageError } from "./errors.js";
import type { StorageBucket, StorageObject, SubjectReference, UploadSession } from "./types.js";

const MAX_METADATA_KEYS = 50;
const MAX_OBJECT_KEY_LENGTH = 1024;

export function normalizeBucketKey(key: string): string {
  const trimmed = key.trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,126}[a-z0-9]$/.test(trimmed)) {
    throw new StorageError("Invalid storage bucket key", "storage_invalid_bucket_key", 400);
  }
  return trimmed;
}

export function normalizeObjectKey(key: string): string {
  const trimmed = key.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_OBJECT_KEY_LENGTH ||
    trimmed.startsWith("/") ||
    trimmed.includes("\\") ||
    trimmed.split("/").includes("..")
  ) {
    throw new StorageError("Invalid storage object key", "storage_invalid_object_key", 400);
  }
  return trimmed;
}

export function normalizeMetadata(metadata: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!metadata) return {};
  const entries = Object.entries(metadata);
  if (entries.length > MAX_METADATA_KEYS) {
    throw new StorageError("Storage metadata has too many keys", "storage_metadata_too_large", 400);
  }
  for (const [key, value] of entries) {
    if (!key || key.length > 128 || value === undefined || typeof value === "function") {
      throw new StorageError("Invalid storage metadata", "storage_invalid_metadata", 400);
    }
  }
  return metadata;
}

export function normalizeUploadPolicy(
  policy: StorageBucket["uploadPolicy"] | undefined
): StorageBucket["uploadPolicy"] | undefined {
  if (!policy) return undefined;
  return {
    maxSizeBytes: normalizeOptionalSize(policy.maxSizeBytes),
    allowedContentTypes: policy.allowedContentTypes?.map((value) => value.trim()).filter(Boolean),
    sessionTtlMs: policy.sessionTtlMs
  };
}

export function normalizeOptionalSize(size: number | undefined): number | undefined {
  if (size === undefined) return undefined;
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new StorageError("Invalid storage object size", "storage_invalid_size", 400);
  }
  return size;
}

export function assertUploadPolicy(bucket: StorageBucket, input: { size?: number; contentType?: string }): void {
  if (
    bucket.uploadPolicy?.maxSizeBytes !== undefined &&
    input.size !== undefined &&
    input.size > bucket.uploadPolicy.maxSizeBytes
  ) {
    throw new StorageError("Storage object exceeds bucket size limit", "storage_size_limit_exceeded", 413);
  }
  if (
    bucket.uploadPolicy?.allowedContentTypes?.length &&
    input.contentType &&
    !bucket.uploadPolicy.allowedContentTypes.includes(input.contentType)
  ) {
    throw new StorageError("Storage content type is not allowed", "storage_content_type_not_allowed", 415);
  }
}

export function assertBucketWritable(bucket: StorageBucket, subject: SubjectReference): void {
  if (bucket.owner && !sameSubject(bucket.owner, subject)) {
    throw new StorageForbiddenError("Storage bucket is not writable by this subject");
  }
}

export function canReadObject(bucket: StorageBucket, object: StorageObject, subject: SubjectReference): boolean {
  return bucket.visibility === "public" || sameSubject(object.owner, subject);
}

export function assertCompletedUploadMatches(
  session: UploadSession,
  size: number,
  contentType?: string,
  checksum?: string
): void {
  if (session.expectedSize !== undefined && size !== session.expectedSize) {
    throw new StorageError("Uploaded object size does not match session", "storage_upload_size_mismatch", 409);
  }
  if (session.expectedContentType && contentType && contentType !== session.expectedContentType) {
    throw new StorageError("Uploaded object content type does not match session", "storage_upload_content_type_mismatch", 409);
  }
  if (session.expectedChecksum && checksum && checksum !== session.expectedChecksum) {
    throw new StorageError("Uploaded object checksum does not match session", "storage_upload_checksum_mismatch", 409);
  }
}

export function assertSubject(expected: SubjectReference, actual: SubjectReference): void {
  if (!sameSubject(expected, actual)) {
    throw new StorageForbiddenError();
  }
}

export function sameSubject(left: SubjectReference, right: SubjectReference): boolean {
  return left.type === right.type && left.id === right.id;
}

export function now(): string {
  return new Date().toISOString();
}
