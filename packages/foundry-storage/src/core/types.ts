export type StorageId = string;
export type StorageVisibility = "private" | "public";
export type UploadSessionStatus = "pending" | "completed" | "expired" | "aborted";

export interface SubjectReference {
  type: string;
  id: string;
}

export interface StorageBucketUploadPolicy {
  maxSizeBytes?: number;
  allowedContentTypes?: string[];
  sessionTtlMs?: number;
}

export interface StorageBucket {
  id: StorageId;
  key: string;
  owner?: SubjectReference;
  visibility: StorageVisibility;
  uploadPolicy?: StorageBucketUploadPolicy;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface StorageObject {
  id: StorageId;
  bucketId: StorageId;
  owner: SubjectReference;
  key: string;
  size: number;
  contentType?: string;
  checksum?: string;
  provider: string;
  providerKey: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  deletedAt?: string;
}

export interface UploadSession {
  id: StorageId;
  subject: SubjectReference;
  bucketId: StorageId;
  objectKey: string;
  expectedSize?: number;
  expectedContentType?: string;
  expectedChecksum?: string;
  status: UploadSessionStatus;
  provider: string;
  providerSession: Record<string, unknown>;
  metadata: Record<string, unknown>;
  expiresAt: string;
  createdAt: string;
  completedAt?: string;
}

export interface CursorPagination {
  limit?: number;
  cursor?: string;
}

export interface PaginatedResult<TItem> {
  items: TItem[];
  nextCursor?: string;
}

export interface StorageDiagnosticsSnapshot {
  provider: string;
  buckets: number;
  objects: number;
  deletedObjects: number;
  pendingUploadSessions: number;
  expiredPendingUploadSessions: number;
}

export interface CreateBucketInput {
  key: string;
  owner?: SubjectReference;
  visibility?: StorageVisibility;
  uploadPolicy?: StorageBucketUploadPolicy;
  metadata?: Record<string, unknown>;
}

export interface CreateUploadInput {
  bucketKey?: string;
  bucketId?: string;
  objectKey: string;
  size?: number;
  contentType?: string;
  checksum?: string;
  metadata?: Record<string, unknown>;
}

export interface CompleteUploadInput {
  uploadSessionId: string;
  size?: number;
  contentType?: string;
  checksum?: string;
}

export interface ProviderUpload {
  provider: string;
  uploadUrl: string;
  method: "PUT" | "POST";
  headers?: Record<string, string>;
  expiresAt: string;
  providerSession: Record<string, unknown>;
}

export interface CreateUploadResult {
  session: UploadSession;
  upload: ProviderUpload;
}

export interface DownloadResult {
  object: StorageObject;
  download: ProviderDownload;
}

export interface ProviderDownload {
  provider: string;
  url: string;
  method: "GET";
  headers?: Record<string, string>;
  expiresAt: string;
}
