export interface StorageSubjectReference {
  type: string;
  id: string;
}

export interface StorageBucketUploadPolicy {
  maxSizeBytes?: number;
  allowedContentTypes?: string[];
  sessionTtlMs?: number;
}

export interface StorageBucket {
  id: string;
  key: string;
  owner?: StorageSubjectReference;
  visibility: "private" | "public";
  uploadPolicy?: StorageBucketUploadPolicy;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface StorageObject {
  id: string;
  bucketId: string;
  owner: StorageSubjectReference;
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
  id: string;
  subject: StorageSubjectReference;
  bucketId: string;
  objectKey: string;
  expectedSize?: number;
  expectedContentType?: string;
  expectedChecksum?: string;
  status: "pending" | "completed" | "expired" | "aborted";
  provider: string;
  providerSession: Record<string, unknown>;
  metadata: Record<string, unknown>;
  expiresAt: string;
  createdAt: string;
  completedAt?: string;
}

export interface ProviderUpload {
  provider: string;
  uploadUrl: string;
  method: "PUT" | "POST";
  headers?: Record<string, string>;
  expiresAt: string;
  providerSession: Record<string, unknown>;
}

export interface ProviderDownload {
  provider: string;
  url: string;
  method: "GET";
  headers?: Record<string, string>;
  expiresAt: string;
}

export interface CreateUploadRequest {
  bucketKey?: string;
  bucketId?: string;
  objectKey: string;
  size?: number;
  contentType?: string;
  checksum?: string;
  metadata?: Record<string, unknown>;
}

export interface CompleteUploadRequest {
  size?: number;
  contentType?: string;
  checksum?: string;
}

export interface CreateUploadResult {
  session: UploadSession;
  upload: ProviderUpload;
}

export interface DownloadResult {
  object: StorageObject;
  download: ProviderDownload;
}

export interface StoragePaginationRequest {
  limit?: number;
  cursor?: string;
}

export interface StoragePaginatedResult<TItem> {
  items: TItem[];
  nextCursor?: string;
}
