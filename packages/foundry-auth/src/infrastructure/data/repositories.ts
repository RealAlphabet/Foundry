import type { DataStore, EntityRecord, JsonValue } from "foundry-data";
import type {
  ActionTransactionManager,
  EventQuery,
  EventRepository,
  FoundationEvent,
  NewFoundationEvent,
  Page,
} from "foundation-core";
import type {
  BackupCode,
  BackupCodeMetadata,
  BackupCodeRepository,
  EntityId,
  NewPasskey,
  NewSession,
  NewUser,
  Passkey,
  PasskeyRepository,
  PasswordCredential,
  PasswordCredentialRepository,
  Session,
  SessionRepository,
  TotpSecret,
  TotpSecretRepository,
  User,
  UserPatch,
  UserRepository
} from "../../core/index.js";
import type { NewBackupCode } from "../../core/index.js";
import type {
  AuthFlow,
  AuthFlowManager,
  CompleteAuthFlowChallengeInput,
  CreateAuthFlowInput,
  RateLimitBucket,
  RateLimitConsumeInput,
  RateLimitConsumeManyInput,
  RateLimitDecision,
  RateLimitStore,
  SecurityAction
} from "../../security/index.js";
import { NotFoundError } from "foundation-core";
import {
  authBackupCodeEntity,
  authEventEntity,
  authFlowEntity,
  authPasskeyEntity,
  authPasswordCredentialEntity,
  authRateLimitEntity,
  authSessionEntity,
  authTotpSecretEntity,
  authUserEntity
} from "../../entities.js";

const RATE_LIMIT_TOKEN_SCALE = 1000;

export interface DataAuthRepositories {
  users: UserRepository;
  credentials: PasswordCredentialRepository;
  sessions: SessionRepository;
  events: EventRepository;
  totpSecrets: TotpSecretRepository;
  authFlows: AuthFlowManager;
  rateLimits: RateLimitStore;
  backupCodes: BackupCodeRepository;
  passkeys: PasskeyRepository;
  actionTransactions: ActionTransactionManager;
}

export function createDataAuthRepositories(data: DataStore): DataAuthRepositories {
  return {
    users: new DataUserRepository(data),
    credentials: new DataPasswordCredentialRepository(data),
    sessions: new DataSessionRepository(data),
    events: new DataEventRepository(data),
    totpSecrets: new DataTotpSecretRepository(data),
    authFlows: new DataAuthFlowManager(data),
    rateLimits: new DataRateLimitStore(data),
    backupCodes: new DataBackupCodeRepository(data),
    passkeys: new DataPasskeyRepository(data),
    actionTransactions: new DataActionTransactionManager(data)
  };
}

export class DataActionTransactionManager implements ActionTransactionManager {
  constructor(private readonly data: DataStore) {}

  run<T>(work: () => Promise<T> | T): Promise<T> {
    return this.data.transaction.run(() => work());
  }
}

export class DataUserRepository implements UserRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewUser): Promise<User> {
    const timestamp = now();
    const record = await this.data.repo(authUserEntity).create({
      email: input.email.toLowerCase(),
      username: input.username,
      displayName: input.displayName,
      avatarUrl: input.avatarUrl ?? null,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    return mapUserRecord(record);
  }

  async findById(id: EntityId): Promise<User | null> {
    const record = await this.data.repo(authUserEntity).findById(id);
    return record ? mapUserRecord(record) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const rows = await this.data.repo(authUserEntity).list({
      where: { email: email.toLowerCase() },
      limit: 1
    });
    return rows[0] ? mapUserRecord(rows[0]) : null;
  }

  async findByUsername(username: string): Promise<User | null> {
    const rows = await this.data.repo(authUserEntity).list({
      where: { username },
      limit: 1
    });
    return rows[0] ? mapUserRecord(rows[0]) : null;
  }

  async update(id: EntityId, patch: UserPatch): Promise<User> {
    const current = await this.findById(id);
    if (!current) throw new NotFoundError("User not found");
    const record = await this.data.repo(authUserEntity).update(id, {
      email: (patch.email ?? current.email).toLowerCase(),
      username: patch.username ?? current.username,
      displayName: patch.displayName ?? current.displayName,
      avatarUrl: patch.avatarUrl === undefined ? current.avatarUrl ?? null : patch.avatarUrl,
      updatedAt: now()
    });
    return mapUserRecord(record);
  }
}

export class DataPasswordCredentialRepository implements PasswordCredentialRepository {
  constructor(private readonly data: DataStore) {}

  async create(userId: EntityId, passwordHash: string): Promise<PasswordCredential> {
    const timestamp = now();
    await this.data.repo(authPasswordCredentialEntity).create({
      userId,
      passwordHash,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    return this.findByUserIdOrThrow(userId);
  }

  async findByUserId(userId: EntityId): Promise<PasswordCredential | null> {
    const rows = await this.data.repo(authPasswordCredentialEntity).list({
      where: { userId },
      limit: 1
    });
    return rows[0] ? mapPasswordCredential(rows[0]) : null;
  }

  async updateHash(userId: EntityId, passwordHash: string): Promise<PasswordCredential> {
    const current = await this.findRecordByUserIdOrThrow(userId);
    await this.data.repo(authPasswordCredentialEntity).update(current.id, {
      passwordHash,
      updatedAt: now()
    });
    return this.findByUserIdOrThrow(userId);
  }

  private async findByUserIdOrThrow(userId: EntityId): Promise<PasswordCredential> {
    const credential = await this.findByUserId(userId);
    if (!credential) throw new NotFoundError("Password credential not found");
    return credential;
  }

  private async findRecordByUserIdOrThrow(userId: EntityId): Promise<PasswordCredentialRecord> {
    const rows = await this.data.repo(authPasswordCredentialEntity).list({
      where: { userId },
      limit: 1
    });
    const record = rows[0];
    if (!record) throw new NotFoundError("Password credential not found");
    return record;
  }
}

export class DataSessionRepository implements SessionRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewSession): Promise<Session> {
    const record = await this.data.repo(authSessionEntity).create({
      userId: input.userId,
      tokenHash: input.tokenHash,
      userAgent: input.context?.userAgent ?? null,
      ipAddress: input.context?.ipAddress ?? null,
      createdAt: now(),
      expiresAt: input.expiresAt,
      revokedAt: null
    });
    return mapSessionRecord(record);
  }

  async findById(id: EntityId): Promise<Session | null> {
    const record = await this.data.repo(authSessionEntity).findById(id);
    return record ? mapSessionRecord(record) : null;
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    const rows = await this.data.repo(authSessionEntity).list({
      where: { tokenHash },
      limit: 1
    });
    return rows[0] ? mapSessionRecord(rows[0]) : null;
  }

  async listByUserId(userId: EntityId): Promise<Session[]> {
    const rows = await this.data.repo(authSessionEntity).list({
      where: { userId },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return rows.map(mapSessionRecord);
  }

  async revoke(id: EntityId, revokedAt = now()): Promise<Session> {
    return mapSessionRecord(await this.data.repo(authSessionEntity).update(id, { revokedAt }));
  }
}

export class DataEventRepository implements EventRepository {
  constructor(private readonly data: DataStore) {}

  async append<TPayload>(event: NewFoundationEvent<TPayload>): Promise<FoundationEvent<TPayload>> {
    const record = await this.data.repo(authEventEntity).create({
      actorId: event.actorId ?? null,
      type: event.type,
      payloadJson: event.payload as JsonValue,
      createdAt: now()
    });
    return mapEventRecord(record) as FoundationEvent<TPayload>;
  }

  async list(query: EventQuery = {}): Promise<Page<FoundationEvent>> {
    const limit = normalizeLimit(query.limit, 200, 50);
    const rows = await this.data.repo(authEventEntity).list({
      where: {
        ...(query.actorId ? { actorId: query.actorId } : {}),
        ...(query.type ? { type: query.type } : {}),
        ...(query.cursor ? { createdAt: { lt: query.cursor } } : {})
      },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit
    });
    const items = rows.map(mapEventRecord);
    return {
      items,
      nextCursor: items.length === limit ? items[items.length - 1]?.createdAt : undefined
    };
  }
}

export class DataTotpSecretRepository implements TotpSecretRepository {
  constructor(private readonly data: DataStore) {}

  async save(userId: EntityId, secretEncrypted: string): Promise<TotpSecret> {
    const existing = await this.findRecordByUserId(userId);
    const enabledAt = now();
    if (existing) {
      await this.data.repo(authTotpSecretEntity).update(existing.id, {
        secretEncrypted,
        enabledAt
      });
    } else {
      await this.data.repo(authTotpSecretEntity).create({
        userId,
        secretEncrypted,
        label: null,
        enabledAt,
        createdAt: enabledAt
      });
    }
    return this.findByUserId(userId) as Promise<TotpSecret>;
  }

  async findByUserId(userId: EntityId): Promise<TotpSecret | null> {
    const record = await this.findRecordByUserId(userId);
    return record ? mapTotpSecretRecord(record) : null;
  }

  async delete(userId: EntityId): Promise<void> {
    const record = await this.findRecordByUserId(userId);
    if (record) await this.data.repo(authTotpSecretEntity).delete(record.id);
  }

  private async findRecordByUserId(userId: EntityId): Promise<TotpSecretRecord | null> {
    const rows = await this.data.repo(authTotpSecretEntity).list({
      where: { userId },
      limit: 1
    });
    return rows[0] ?? null;
  }
}

export class DataPasskeyRepository implements PasskeyRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewPasskey): Promise<Passkey> {
    const record = await this.data.repo(authPasskeyEntity).create({
      userId: input.userId,
      credentialId: input.credentialId,
      publicKey: input.publicKey,
      counter: input.counter ?? 0,
      name: input.name,
      transports: input.transports ?? [],
      createdAt: now(),
      lastUsedAt: null,
      disabledAt: null
    });
    return mapPasskeyRecord(record);
  }

  async listByUserId(userId: EntityId): Promise<Passkey[]> {
    const rows = await this.data.repo(authPasskeyEntity).list({
      where: { userId, disabledAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return rows.map(mapPasskeyRecord);
  }

  async findByCredentialId(credentialId: string): Promise<Passkey | null> {
    const rows = await this.data.repo(authPasskeyEntity).list({
      where: { credentialId, disabledAt: { isNull: true } },
      limit: 1
    });
    return rows[0] ? mapPasskeyRecord(rows[0]) : null;
  }

  async delete(userId: EntityId, id: EntityId): Promise<void> {
    const record = await this.data.repo(authPasskeyEntity).findById(id);
    if (record?.userId === userId) {
      await this.data.repo(authPasskeyEntity).update(id, { disabledAt: now() });
    }
  }

  countByUserId(userId: EntityId): Promise<number> {
    return this.data.repo(authPasskeyEntity).count({ userId, disabledAt: { isNull: true } });
  }

  async updateCounter(id: EntityId, counter: number, lastUsedAt = now()): Promise<Passkey> {
    const record = await this.data.repo(authPasskeyEntity).update(id, { counter, lastUsedAt });
    return mapPasskeyRecord(record);
  }
}

export class DataBackupCodeRepository implements BackupCodeRepository {
  constructor(private readonly data: DataStore) {}

  async replaceForUser(userId: EntityId, codes: NewBackupCode[]): Promise<BackupCode[]> {
    const createdAt = now();
    await this.revokeAllForUser(userId, createdAt);
    const created: BackupCode[] = [];
    for (const code of codes) {
      const record = await this.data.repo(authBackupCodeEntity).create({
        ...(code.id ? { id: code.id } : {}),
        userId,
        codeHash: code.codeHash,
        createdAt,
        usedAt: null,
        revokedAt: null
      });
      created.push(mapBackupCodeRecord(record));
    }
    return created;
  }

  async findActiveByHash(codeHash: string): Promise<BackupCode | null> {
    const rows = await this.data.repo(authBackupCodeEntity).list({
      where: { codeHash, usedAt: { isNull: true }, revokedAt: { isNull: true } },
      limit: 1
    });
    return rows[0] ? mapBackupCodeRecord(rows[0]) : null;
  }

  async consume(id: EntityId, usedAt = now()): Promise<BackupCode> {
    const record = await this.data.repo(authBackupCodeEntity).findById(id);
    if (!record || record.usedAt || record.revokedAt) {
      throw new NotFoundError("Backup code not found");
    }
    return mapBackupCodeRecord(await this.data.repo(authBackupCodeEntity).update(id, { usedAt }));
  }

  countActiveByUserId(userId: EntityId): Promise<number> {
    return this.data.repo(authBackupCodeEntity).count({
      userId,
      usedAt: { isNull: true },
      revokedAt: { isNull: true }
    });
  }

  async revokeAllForUser(userId: EntityId, revokedAt = now()): Promise<void> {
    const records = await this.data.repo(authBackupCodeEntity).list({
      where: { userId, revokedAt: { isNull: true } },
      limit: 500
    });
    for (const record of records) {
      await this.data.repo(authBackupCodeEntity).update(record.id, { revokedAt });
    }
  }

  async getMetadata(userId: EntityId): Promise<BackupCodeMetadata> {
    const all = await this.data.repo(authBackupCodeEntity).list({
      where: { userId },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: 500
    });
    const used = all
      .filter((code) => code.usedAt)
      .sort((left, right) => (right.usedAt ?? "").localeCompare(left.usedAt ?? ""))[0];
    return {
      remaining: await this.countActiveByUserId(userId),
      createdAt: all[0]?.createdAt,
      lastUsedAt: used?.usedAt ?? undefined
    };
  }
}

export class DataAuthFlowManager implements AuthFlowManager {
  constructor(private readonly data: DataStore) {}

  async create(input: CreateAuthFlowInput): Promise<AuthFlow> {
    const record = await this.data.repo(authFlowEntity).create({
      action: input.action,
      subjectKey: input.subjectKey,
      status: "pending",
      challenges: input.challenges as unknown as string[],
      completedChallenges: [],
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 5,
      contextJson: input.context as Record<string, JsonValue>,
      metadata: null,
      createdAt: now(),
      expiresAt: input.expiresAt,
      completedAt: null
    });
    return mapAuthFlowRecord(record);
  }

  async get(flowId: string, timestamp = new Date()): Promise<AuthFlow | null> {
    const record = await this.data.repo(authFlowEntity).findById(flowId);
    if (!record) return null;
    if ((record.status === "pending" || record.status === "completed") && record.expiresAt <= timestamp.toISOString()) {
      await this.data.repo(authFlowEntity).update(flowId, { status: "expired" });
      return null;
    }
    if (record.status !== "pending" && record.status !== "completed") {
      return null;
    }
    return mapAuthFlowRecord(record);
  }

  async listActive(action: SecurityAction, subjectKey: string, timestamp = new Date()): Promise<AuthFlow[]> {
    const records = await this.data.repo(authFlowEntity).list({
      where: {
        action,
        subjectKey,
        status: { in: ["pending", "completed"] },
        expiresAt: { gt: timestamp.toISOString() }
      },
      orderBy: [{ field: "createdAt", direction: "asc" }]
    });
    return records.map(mapAuthFlowRecord);
  }

  async completeChallenge(input: CompleteAuthFlowChallengeInput): Promise<AuthFlow> {
    const flow = await this.get(input.flowId);
    if (!flow) throw new Error("Auth flow not found");
    if (flow.status === "completed") return flow;

    const completedChallenges = [
      ...flow.completedChallenges.filter(
        (challenge) =>
          challenge.type !== input.challenge.type ||
          challenge.provider !== input.challenge.provider ||
          challenge.name !== input.challenge.name
      ),
      input.challenge
    ];
    const completed = flow.challenges.every((challenge) =>
      completedChallenges.some((completedChallenge) => challengeMatchesCompleted(challenge, completedChallenge))
    );
    const record = await this.data.repo(authFlowEntity).update(flow.id, {
      completedChallenges: completedChallenges as unknown as string[],
      status: completed ? "completed" : "pending",
      completedAt: completed ? input.challenge.completedAt : null
    });
    return mapAuthFlowRecord(record);
  }

  async recordFailedAttempt(flowId: string, timestamp = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, timestamp);
    if (!flow || flow.status !== "pending") return null;
    const attempts = flow.attempts + 1;
    const status = attempts >= flow.maxAttempts ? "cancelled" : flow.status;
    await this.data.repo(authFlowEntity).update(flowId, { attempts, status });
    return status === "pending" ? this.get(flowId, timestamp) : null;
  }

  async consume(flowId: string, timestamp = new Date()): Promise<AuthFlow | null> {
    const flow = await this.get(flowId, timestamp);
    if (!flow) return null;
    await this.data.repo(authFlowEntity).update(flowId, { status: "consumed" });
    return { ...flow, status: "consumed" };
  }

  async cancel(flowId: string): Promise<void> {
    const flow = await this.get(flowId);
    if (flow) await this.data.repo(authFlowEntity).update(flowId, { status: "cancelled" });
  }

  async cancelActive(action: SecurityAction, subjectKey: string): Promise<void> {
    const active = await this.listActive(action, subjectKey);
    for (const flow of active) {
      await this.data.repo(authFlowEntity).update(flow.id, { status: "cancelled" });
    }
  }
}

export class DataRateLimitStore implements RateLimitStore {
  constructor(private readonly data: DataStore) {}

  consume(input: RateLimitConsumeInput): Promise<RateLimitDecision> {
    return this.consumeMany({
      now: input.now,
      buckets: [
        {
          key: input.key,
          capacity: input.capacity,
          refillPeriodMs: input.refillPeriodMs,
          cost: input.cost
        }
      ]
    });
  }

  async consumeMany(input: RateLimitConsumeManyInput): Promise<RateLimitDecision> {
    return this.data.transaction.run(async () => {
      const decisions = await Promise.all(input.buckets.map((bucket) => this.preview(bucket, input.now)));
      const blocked = decisions
        .filter((decision) => !decision.allowed)
        .sort((left, right) => (right.retryAfterSeconds ?? 0) - (left.retryAfterSeconds ?? 0))[0];
      if (blocked) return blocked;

      for (const decision of decisions) {
        const existing = await this.findBucket(decision.key);
        if (existing) {
          await this.data.repo(authRateLimitEntity).update(existing.id, {
            tokens: decision.tokensAfterConsume,
            updatedAtMs: input.now.getTime()
          });
        } else {
          await this.data.repo(authRateLimitEntity).create({
            bucketKey: decision.key,
            tokens: decision.tokensAfterConsume,
            updatedAtMs: input.now.getTime()
          });
        }
      }

      const strictest = decisions.sort((left, right) => left.remaining - right.remaining)[0];
      return {
        allowed: true,
        remaining: strictest?.remaining ?? 0,
        resetAt: strictest?.resetAt ?? input.now.toISOString()
      };
    });
  }

  private async preview(bucket: RateLimitBucket, timestamp: Date): Promise<PreviewDecision> {
    const nowMs = timestamp.getTime();
    const row = await this.findBucket(bucket.key);
    const cost = (bucket.cost ?? 1) * RATE_LIMIT_TOKEN_SCALE;
    const capacity = bucket.capacity * RATE_LIMIT_TOKEN_SCALE;
    const refillRatePerMs = capacity / bucket.refillPeriodMs;
    const current = row ?? {
      bucketKey: bucket.key,
      tokens: capacity,
      updatedAtMs: nowMs
    };
    const elapsedMs = Math.max(0, nowMs - current.updatedAtMs);
    const tokens = Math.min(capacity, Math.floor(current.tokens + elapsedMs * refillRatePerMs));

    if (tokens < cost) {
      const missing = cost - tokens;
      const retryAfterSeconds = Math.ceil(missing / refillRatePerMs / 1000);
      return {
        allowed: false,
        remaining: Math.floor(tokens / RATE_LIMIT_TOKEN_SCALE),
        retryAfterSeconds,
        resetAt: new Date(nowMs + retryAfterSeconds * 1000).toISOString(),
        blockedKey: bucket.key,
        key: bucket.key,
        tokensAfterConsume: tokens
      };
    }

    const remaining = tokens - cost;
    const resetAfterMs = (capacity - remaining) / refillRatePerMs;
    return {
      allowed: true,
      remaining: Math.floor(remaining / RATE_LIMIT_TOKEN_SCALE),
      resetAt: new Date(nowMs + resetAfterMs).toISOString(),
      key: bucket.key,
      tokensAfterConsume: remaining
    };
  }

  private async findBucket(bucketKey: string): Promise<RateLimitRecord | null> {
    const rows = await this.data.repo(authRateLimitEntity).list({
      where: { bucketKey },
      limit: 1
    });
    return rows[0] ?? null;
  }
}

type PasswordCredentialRecord = EntityRecord<typeof authPasswordCredentialEntity>;
type UserRecord = EntityRecord<typeof authUserEntity>;
type SessionRecord = EntityRecord<typeof authSessionEntity>;
type TotpSecretRecord = EntityRecord<typeof authTotpSecretEntity>;
type PasskeyRecord = EntityRecord<typeof authPasskeyEntity>;
type BackupCodeRecord = EntityRecord<typeof authBackupCodeEntity>;
type EventRecord = EntityRecord<typeof authEventEntity>;
type AuthFlowRecord = EntityRecord<typeof authFlowEntity>;
type RateLimitRecord = EntityRecord<typeof authRateLimitEntity>;

type PreviewDecision = RateLimitDecision & {
  key: string;
  tokensAfterConsume: number;
};

function mapUserRecord(record: UserRecord): User {
  return {
    id: record.id,
    email: record.email,
    username: record.username,
    displayName: record.displayName,
    avatarUrl: record.avatarUrl ?? undefined,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt ?? record.createdAt
  };
}

function mapSessionRecord(record: SessionRecord): Session {
  return {
    id: record.id,
    userId: record.userId,
    tokenHash: record.tokenHash,
    userAgent: record.userAgent ?? undefined,
    ipAddress: record.ipAddress ?? undefined,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt ?? undefined
  };
}

function mapPasswordCredential(record: PasswordCredentialRecord): PasswordCredential {
  return {
    userId: record.userId,
    passwordHash: record.passwordHash,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt ?? record.createdAt
  };
}

function mapEventRecord(record: EventRecord): FoundationEvent {
  return {
    id: record.id,
    actorId: record.actorId ?? undefined,
    type: record.type,
    payload: record.payloadJson,
    createdAt: record.createdAt
  };
}

function mapTotpSecretRecord(record: TotpSecretRecord): TotpSecret {
  return {
    userId: record.userId,
    secretEncrypted: record.secretEncrypted,
    enabledAt: record.enabledAt ?? record.createdAt
  };
}

function mapPasskeyRecord(record: PasskeyRecord): Passkey {
  return {
    id: record.id,
    userId: record.userId,
    credentialId: record.credentialId,
    publicKey: record.publicKey,
    counter: record.counter,
    name: record.name ?? "Passkey",
    transports: record.transports ?? [],
    createdAt: record.createdAt,
    lastUsedAt: record.lastUsedAt ?? undefined
  };
}

function mapBackupCodeRecord(record: BackupCodeRecord): BackupCode {
  return {
    id: record.id,
    userId: record.userId,
    codeHash: record.codeHash,
    createdAt: record.createdAt,
    usedAt: record.usedAt ?? undefined,
    revokedAt: record.revokedAt ?? undefined
  };
}

function mapAuthFlowRecord(record: AuthFlowRecord): AuthFlow {
  return {
    id: record.id,
    action: record.action,
    subjectKey: record.subjectKey,
    status: record.status,
    challenges: record.challenges as unknown as AuthFlow["challenges"],
    completedChallenges: record.completedChallenges as unknown as AuthFlow["completedChallenges"],
    attempts: record.attempts,
    maxAttempts: record.maxAttempts,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    completedAt: record.completedAt ?? undefined,
    context: record.contextJson as AuthFlow["context"]
  };
}

function challengeMatchesCompleted(
  challenge: { type: string; provider?: string; name?: string },
  completed: { type: string; provider?: string; name?: string }
): boolean {
  return (
    challenge.type === completed.type &&
    challenge.provider === completed.provider &&
    challenge.name === completed.name
  );
}

function normalizeLimit(limit: number | undefined, max: number, fallback: number): number {
  if (!Number.isInteger(limit) || limit === undefined || limit < 1) return fallback;
  return Math.min(limit, max);
}

function now(): string {
  return new Date().toISOString();
}
