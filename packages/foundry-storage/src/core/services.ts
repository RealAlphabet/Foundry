import type { EventBus } from "foundation-core";
import { ConflictError } from "foundation-core";
import type { StorageProvider } from "./provider.js";
import type { StorageRepositories } from "./repositories.js";
import { StorageForbiddenError, StorageNotFoundError, StorageError } from "./errors.js";
import type {
  CompleteUploadInput,
  CreateBucketInput,
  CreateUploadInput,
  CreateUploadResult,
  CursorPagination,
  DownloadResult,
  PaginatedResult,
  StorageBucket,
  StorageDiagnosticsSnapshot,
  StorageObject,
  SubjectReference,
  UploadSession
} from "./types.js";

const DEFAULT_UPLOAD_SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_METADATA_KEYS = 50;
const MAX_OBJECT_KEY_LENGTH = 1024;

export interface StorageServices {
  buckets: StorageBucketService;
  objects: StorageObjectService;
  diagnostics: StorageDiagnosticsService;
}

export interface CreateStorageServicesOptions {
  provider: StorageProvider;
  events?: EventBus;
}

export function createStorageServices(
  repositories: StorageRepositories,
  options: CreateStorageServicesOptions
): StorageServices {
  const buckets = new StorageBucketService(repositories);
  const objects = new StorageObjectService(repositories, options.provider, options.events);
  const diagnostics = new StorageDiagnosticsService(repositories, options.provider);
  return { buckets, objects, diagnostics };
}

export class StorageBucketService {
  constructor(private readonly repositories: StorageRepositories) {}

  async create(input: CreateBucketInput): Promise<StorageBucket> {
    const key = normalizeBucketKey(input.key);
    const existing = await this.repositories.buckets.findByKey(key);
    if (existing) {
      throw new ConflictError("Storage bucket already exists");
    }

    return this.repositories.transactions.run((repositories) =>
      repositories.buckets.create({
        key,
        owner: input.owner,
        visibility: input.visibility ?? "private",
        uploadPolicy: normalizeUploadPolicy(input.uploadPolicy),
        metadata: normalizeMetadata(input.metadata)
      })
    );
  }

  list(): Promise<StorageBucket[]> {
    return this.repositories.buckets.list();
  }
}

export class StorageObjectService {
  constructor(
    private readonly repositories: StorageRepositories,
    private readonly provider: StorageProvider,
    private readonly events?: EventBus
  ) {}

  async createUpload(subject: SubjectReference, input: CreateUploadInput): Promise<CreateUploadResult> {
    const bucket = await this.resolveBucket(input);
    assertBucketWritable(bucket, subject);

    const objectKey = normalizeObjectKey(input.objectKey);
    const metadata = normalizeMetadata(input.metadata);
    const expectedSize = normalizeOptionalSize(input.size);
    assertUploadPolicy(bucket, {
      size: expectedSize,
      contentType: input.contentType
    });

    const existing = await this.repositories.objects.findByBucketAndKey(bucket.id, objectKey);
    if (existing) {
      throw new ConflictError("Storage object already exists");
    }

    const expiresAt = new Date(Date.now() + (bucket.uploadPolicy?.sessionTtlMs ?? DEFAULT_UPLOAD_SESSION_TTL_MS)).toISOString();
    const upload = await this.provider.createUpload({
      bucketKey: bucket.key,
      objectKey,
      size: expectedSize,
      contentType: input.contentType,
      checksum: input.checksum,
      expiresAt,
      metadata
    });

    const session = await this.repositories.transactions.run((repositories) =>
      repositories.uploadSessions.create({
        subject,
        bucketId: bucket.id,
        objectKey,
        expectedSize,
        expectedContentType: input.contentType,
        expectedChecksum: input.checksum,
        status: "pending",
        provider: upload.provider,
        providerSession: upload.providerSession,
        metadata,
        expiresAt
      })
    );

    await this.events?.emit("storage.upload_session.created", { uploadSessionId: session.id, bucketId: bucket.id }, { actorId: subject.id });
    return { session, upload };
  }

  async completeUpload(subject: SubjectReference, input: CompleteUploadInput): Promise<StorageObject> {
    const session = await this.requireUploadSession(input.uploadSessionId);
    assertSubject(session.subject, subject);
    if (session.status !== "pending") {
      throw new StorageError("Upload session is not pending", "storage_upload_session_not_pending", 409);
    }
    if (session.expiresAt <= now()) {
      await this.repositories.uploadSessions.updateStatus(session.id, "expired");
      throw new StorageError("Upload session expired", "storage_upload_session_expired", 409);
    }

    const bucket = await this.requireBucket(session.bucketId);
    const providerObject = await this.provider.completeUpload({
      providerSession: session.providerSession,
      size: input.size ?? session.expectedSize,
      contentType: input.contentType ?? session.expectedContentType,
      checksum: input.checksum ?? session.expectedChecksum
    });

    assertCompletedUploadMatches(session, providerObject.size, providerObject.contentType, providerObject.checksum);

    const object = await this.repositories.transactions.run(async (repositories) => {
      const existing = await repositories.objects.findByBucketAndKey(bucket.id, session.objectKey);
      if (existing) {
        throw new ConflictError("Storage object already exists");
      }
      const created = await repositories.objects.create({
        bucketId: bucket.id,
        owner: session.subject,
        key: session.objectKey,
        size: providerObject.size,
        contentType: providerObject.contentType ?? session.expectedContentType,
        checksum: providerObject.checksum ?? session.expectedChecksum,
        provider: providerObject.provider,
        providerKey: providerObject.providerKey,
        metadata: session.metadata
      });
      await repositories.uploadSessions.updateStatus(session.id, "completed", now());
      return created;
    });

    await this.events?.emit("storage.object.created", { objectId: object.id, bucketId: object.bucketId }, { actorId: subject.id });
    return object;
  }

  async list(subject: SubjectReference, options: CursorPagination = {}): Promise<PaginatedResult<StorageObject>> {
    return this.repositories.objects.listByOwner(subject, options);
  }

  async download(subject: SubjectReference, objectId: string): Promise<DownloadResult> {
    const object = await this.requireObject(objectId);
    const bucket = await this.requireBucket(object.bucketId);
    if (!canReadObject(bucket, object, subject)) {
      throw new StorageForbiddenError();
    }

    const download = await this.provider.createDownload({
      providerKey: object.providerKey,
      contentType: object.contentType,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString()
    });
    return { object, download };
  }

  async delete(subject: SubjectReference, objectId: string): Promise<StorageObject> {
    const object = await this.requireObject(objectId);
    if (!sameSubject(object.owner, subject)) {
      throw new StorageForbiddenError();
    }

    const deleted = await this.repositories.transactions.run((repositories) =>
      repositories.objects.markDeleted(object.id, now())
    );
    await this.provider.deleteObject({ providerKey: object.providerKey });
    await this.events?.emit("storage.object.deleted", { objectId: object.id, bucketId: object.bucketId }, { actorId: subject.id });
    return deleted;
  }

  async expireUploadSessions(limit = 100): Promise<UploadSession[]> {
    const expired = await this.repositories.uploadSessions.listPendingExpired(now(), limit);
    const updated: UploadSession[] = [];
    for (const session of expired) {
      updated.push(await this.repositories.uploadSessions.updateStatus(session.id, "expired"));
    }
    return updated;
  }

  private async resolveBucket(input: CreateUploadInput): Promise<StorageBucket> {
    if (input.bucketId) return this.requireBucket(input.bucketId);
    if (input.bucketKey) {
      const bucket = await this.repositories.buckets.findByKey(normalizeBucketKey(input.bucketKey));
      if (bucket) return bucket;
    }
    throw new StorageNotFoundError("Storage bucket not found");
  }

  private async requireBucket(id: string): Promise<StorageBucket> {
    const bucket = await this.repositories.buckets.findById(id);
    if (!bucket) throw new StorageNotFoundError("Storage bucket not found");
    return bucket;
  }

  private async requireObject(id: string): Promise<StorageObject> {
    const object = await this.repositories.objects.findById(id);
    if (!object || object.deletedAt) throw new StorageNotFoundError("Storage object not found");
    return object;
  }

  private async requireUploadSession(id: string): Promise<UploadSession> {
    const session = await this.repositories.uploadSessions.findById(id);
    if (!session) throw new StorageNotFoundError("Upload session not found");
    return session;
  }
}

export class StorageDiagnosticsService {
  constructor(
    private readonly repositories: StorageRepositories,
    private readonly provider: StorageProvider
  ) {}

  async snapshot(): Promise<StorageDiagnosticsSnapshot> {
    const snapshot = await this.repositories.readModels.diagnostics(now());
    return { ...snapshot, provider: this.provider.name };
  }
}

function normalizeBucketKey(key: string): string {
  const trimmed = key.trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,126}[a-z0-9]$/.test(trimmed)) {
    throw new StorageError("Invalid storage bucket key", "storage_invalid_bucket_key", 400);
  }
  return trimmed;
}

function normalizeObjectKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed || trimmed.length > MAX_OBJECT_KEY_LENGTH || trimmed.startsWith("/") || trimmed.includes("\\") || trimmed.split("/").includes("..")) {
    throw new StorageError("Invalid storage object key", "storage_invalid_object_key", 400);
  }
  return trimmed;
}

function normalizeMetadata(metadata: Record<string, unknown> | undefined): Record<string, unknown> {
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

function normalizeUploadPolicy(policy: StorageBucket["uploadPolicy"] | undefined): StorageBucket["uploadPolicy"] | undefined {
  if (!policy) return undefined;
  return {
    maxSizeBytes: normalizeOptionalSize(policy.maxSizeBytes),
    allowedContentTypes: policy.allowedContentTypes?.map((value) => value.trim()).filter(Boolean),
    sessionTtlMs: policy.sessionTtlMs
  };
}

function normalizeOptionalSize(size: number | undefined): number | undefined {
  if (size === undefined) return undefined;
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new StorageError("Invalid storage object size", "storage_invalid_size", 400);
  }
  return size;
}

function assertUploadPolicy(bucket: StorageBucket, input: { size?: number; contentType?: string }): void {
  if (bucket.uploadPolicy?.maxSizeBytes !== undefined && input.size !== undefined && input.size > bucket.uploadPolicy.maxSizeBytes) {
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

function assertBucketWritable(bucket: StorageBucket, subject: SubjectReference): void {
  if (bucket.owner && !sameSubject(bucket.owner, subject)) {
    throw new StorageForbiddenError("Storage bucket is not writable by this subject");
  }
}

function canReadObject(bucket: StorageBucket, object: StorageObject, subject: SubjectReference): boolean {
  return bucket.visibility === "public" || sameSubject(object.owner, subject);
}

function assertCompletedUploadMatches(session: UploadSession, size: number, contentType?: string, checksum?: string): void {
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

function assertSubject(expected: SubjectReference, actual: SubjectReference): void {
  if (!sameSubject(expected, actual)) {
    throw new StorageForbiddenError();
  }
}

function sameSubject(left: SubjectReference, right: SubjectReference): boolean {
  return left.type === right.type && left.id === right.id;
}

function now(): string {
  return new Date().toISOString();
}
