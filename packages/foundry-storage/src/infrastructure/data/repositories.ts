import type { DataStore, EntityRecord } from "foundry-data";
import type {
  StorageBucketRepository,
  StorageObjectRepository,
  StorageReadModelRepository,
  StorageRepositories,
  StorageTransactionManager,
  UploadSessionRepository
} from "../../core/repositories.js";
import type {
  CursorPagination,
  PaginatedResult,
  StorageBucket,
  StorageDiagnosticsSnapshot,
  StorageObject,
  SubjectReference,
  UploadSession,
  UploadSessionStatus
} from "../../core/types.js";
import {
  storageBucketEntity,
  storageObjectEntity,
  storageUploadSessionEntity
} from "./entities.js";

export function createDataStorageRepositories(data: DataStore): Omit<StorageRepositories, "transactions"> {
  return {
    buckets: new DataStorageBucketRepository(data),
    objects: new DataStorageObjectRepository(data),
    uploadSessions: new DataUploadSessionRepository(data),
    readModels: new DataStorageReadModelRepository(data)
  };
}

export class DataStorageBucketRepository implements StorageBucketRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<StorageBucket, "id" | "createdAt" | "updatedAt">): Promise<StorageBucket> {
    const timestamp = now();
    const record = await this.data.repo(storageBucketEntity).create({
      key: input.key,
      owner: input.owner ?? null,
      visibility: input.visibility,
      uploadPolicyJson: input.uploadPolicy ?? null,
      metadataJson: input.metadata,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    return mapBucketRecord(record);
  }

  async findById(id: string): Promise<StorageBucket | null> {
    const record = await this.data.repo(storageBucketEntity).findById(id);
    return record ? mapBucketRecord(record) : null;
  }

  async findByKey(key: string): Promise<StorageBucket | null> {
    const rows = await this.data.repo(storageBucketEntity).list({ where: { key }, limit: 1 });
    return rows[0] ? mapBucketRecord(rows[0]) : null;
  }

  async list(): Promise<StorageBucket[]> {
    const records = await this.data.repo(storageBucketEntity).list({
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapBucketRecord);
  }
}

export class DataStorageObjectRepository implements StorageObjectRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<StorageObject, "id" | "createdAt" | "deletedAt">): Promise<StorageObject> {
    const record = await this.data.repo(storageObjectEntity).create({
      bucketId: input.bucketId,
      owner: input.owner,
      key: input.key,
      size: input.size,
      contentType: input.contentType ?? null,
      checksum: input.checksum ?? null,
      provider: input.provider,
      providerKey: input.providerKey,
      metadataJson: input.metadata,
      createdAt: now(),
      deletedAt: null
    });
    return mapObjectRecord(record);
  }

  async findById(id: string): Promise<StorageObject | null> {
    const record = await this.data.repo(storageObjectEntity).findById(id);
    return record ? mapObjectRecord(record) : null;
  }

  async findByBucketAndKey(bucketId: string, key: string): Promise<StorageObject | null> {
    const rows = await this.data.repo(storageObjectEntity).list({
      where: { bucketId, key, deletedAt: { isNull: true } },
      limit: 1
    });
    return rows[0] ? mapObjectRecord(rows[0]) : null;
  }

  async listByBucket(bucketId: string, options: CursorPagination = {}): Promise<PaginatedResult<StorageObject>> {
    const page = await this.data.repo(storageObjectEntity).paginate({
      where: { bucketId, deletedAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: normalizeLimit(options.limit),
      cursor: options.cursor
    });
    return { items: page.items.map(mapObjectRecord), nextCursor: page.nextCursor ?? undefined };
  }

  async listByOwner(owner: SubjectReference, options: CursorPagination = {}): Promise<PaginatedResult<StorageObject>> {
    const page = await this.data.repo(storageObjectEntity).paginate({
      where: { owner, deletedAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: normalizeLimit(options.limit),
      cursor: options.cursor
    });
    return { items: page.items.map(mapObjectRecord), nextCursor: page.nextCursor ?? undefined };
  }

  async markDeleted(id: string, deletedAt = now()): Promise<StorageObject> {
    const record = await this.data.repo(storageObjectEntity).update(id, { deletedAt });
    return mapObjectRecord(record);
  }
}

export class DataUploadSessionRepository implements UploadSessionRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<UploadSession, "id" | "createdAt" | "completedAt">): Promise<UploadSession> {
    const record = await this.data.repo(storageUploadSessionEntity).create({
      subject: input.subject,
      bucketId: input.bucketId,
      objectKey: input.objectKey,
      expectedSize: input.expectedSize ?? null,
      expectedContentType: input.expectedContentType ?? null,
      expectedChecksum: input.expectedChecksum ?? null,
      status: input.status,
      provider: input.provider,
      providerSessionJson: input.providerSession,
      metadataJson: input.metadata,
      expiresAt: input.expiresAt,
      createdAt: now(),
      completedAt: null
    });
    return mapUploadSessionRecord(record);
  }

  async findById(id: string): Promise<UploadSession | null> {
    const record = await this.data.repo(storageUploadSessionEntity).findById(id);
    return record ? mapUploadSessionRecord(record) : null;
  }

  async updateStatus(id: string, status: UploadSessionStatus, completedAt?: string): Promise<UploadSession> {
    const record = await this.data.repo(storageUploadSessionEntity).update(id, {
      status,
      completedAt: completedAt ?? (status === "completed" ? now() : null)
    });
    return mapUploadSessionRecord(record);
  }

  async listPendingExpired(timestamp: string, limit = 100): Promise<UploadSession[]> {
    const records = await this.data.repo(storageUploadSessionEntity).list({
      where: { status: "pending", expiresAt: { lte: timestamp } },
      orderBy: [{ field: "expiresAt", direction: "asc" }],
      limit: normalizeLimit(limit)
    });
    return records.map(mapUploadSessionRecord);
  }
}

export class DataStorageReadModelRepository implements StorageReadModelRepository {
  constructor(private readonly data: DataStore) {}

  async diagnostics(timestamp = now()): Promise<StorageDiagnosticsSnapshot> {
    return {
      provider: "data",
      buckets: await this.data.repo(storageBucketEntity).count(),
      objects: await this.data.repo(storageObjectEntity).count({ deletedAt: { isNull: true } }),
      deletedObjects: await this.data.repo(storageObjectEntity).count({ deletedAt: { isNull: false } }),
      pendingUploadSessions: await this.data.repo(storageUploadSessionEntity).count({ status: "pending" }),
      expiredPendingUploadSessions: await this.data
        .repo(storageUploadSessionEntity)
        .count({ status: "pending", expiresAt: { lte: timestamp } })
    };
  }
}

export class DataStorageTransactionManager implements StorageTransactionManager {
  constructor(
    private readonly data: DataStore,
    private readonly repositories: () => StorageRepositories
  ) {}

  run<T>(work: (repositories: StorageRepositories) => Promise<T> | T): Promise<T> {
    return this.data.transaction.run(() => work(this.repositories()));
  }
}

type BucketRecord = EntityRecord<typeof storageBucketEntity>;
type ObjectRecord = EntityRecord<typeof storageObjectEntity>;
type UploadSessionRecord = EntityRecord<typeof storageUploadSessionEntity>;

function mapBucketRecord(record: BucketRecord): StorageBucket {
  return {
    id: record.id,
    key: record.key,
    owner: record.owner ?? undefined,
    visibility: record.visibility,
    uploadPolicy: (record.uploadPolicyJson as StorageBucket["uploadPolicy"] | null) ?? undefined,
    metadata: record.metadataJson,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

function mapObjectRecord(record: ObjectRecord): StorageObject {
  return {
    id: record.id,
    bucketId: record.bucketId,
    owner: record.owner,
    key: record.key,
    size: record.size,
    contentType: record.contentType ?? undefined,
    checksum: record.checksum ?? undefined,
    provider: record.provider,
    providerKey: record.providerKey,
    metadata: record.metadataJson,
    createdAt: record.createdAt,
    deletedAt: record.deletedAt ?? undefined
  };
}

function mapUploadSessionRecord(record: UploadSessionRecord): UploadSession {
  return {
    id: record.id,
    subject: record.subject,
    bucketId: record.bucketId,
    objectKey: record.objectKey,
    expectedSize: record.expectedSize ?? undefined,
    expectedContentType: record.expectedContentType ?? undefined,
    expectedChecksum: record.expectedChecksum ?? undefined,
    status: record.status,
    provider: record.provider,
    providerSession: record.providerSessionJson,
    metadata: record.metadataJson,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    completedAt: record.completedAt ?? undefined
  };
}

function now(): string {
  return new Date().toISOString();
}

function normalizeLimit(limit: number | undefined): number {
  if (!Number.isInteger(limit) || limit === undefined || limit < 1) return 100;
  return Math.min(limit, 500);
}
