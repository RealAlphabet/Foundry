import type {
  CursorPagination,
  PaginatedResult,
  StorageBucket,
  StorageDiagnosticsSnapshot,
  StorageId,
  StorageObject,
  SubjectReference,
  UploadSession,
  UploadSessionStatus
} from "./types.js";

export interface StorageBucketRepository {
  create(input: Omit<StorageBucket, "id" | "createdAt" | "updatedAt">): Promise<StorageBucket>;
  findById(id: StorageId): Promise<StorageBucket | null>;
  findByKey(key: string): Promise<StorageBucket | null>;
  list(): Promise<StorageBucket[]>;
}

export interface StorageObjectRepository {
  create(input: Omit<StorageObject, "id" | "createdAt" | "deletedAt">): Promise<StorageObject>;
  findById(id: StorageId): Promise<StorageObject | null>;
  findByBucketAndKey(bucketId: StorageId, key: string): Promise<StorageObject | null>;
  listByBucket(bucketId: StorageId, options?: CursorPagination): Promise<PaginatedResult<StorageObject>>;
  listByOwner(owner: SubjectReference, options?: CursorPagination): Promise<PaginatedResult<StorageObject>>;
  markDeleted(id: StorageId, deletedAt?: string): Promise<StorageObject>;
}

export interface UploadSessionRepository {
  create(input: Omit<UploadSession, "id" | "createdAt" | "completedAt">): Promise<UploadSession>;
  findById(id: StorageId): Promise<UploadSession | null>;
  updateStatus(id: StorageId, status: UploadSessionStatus, completedAt?: string): Promise<UploadSession>;
  listPendingExpired(now: string, limit?: number): Promise<UploadSession[]>;
}

export interface StorageReadModelRepository {
  diagnostics(now?: string): Promise<StorageDiagnosticsSnapshot>;
}

export interface StorageTransactionManager {
  run<T>(work: (repositories: StorageRepositories) => Promise<T> | T): Promise<T>;
}

export interface StorageRepositories {
  transactions: StorageTransactionManager;
  buckets: StorageBucketRepository;
  objects: StorageObjectRepository;
  uploadSessions: UploadSessionRepository;
  readModels: StorageReadModelRepository;
}
