import type { DataStore, EntityRecord } from "foundry-data";
import { ConflictError } from "foundation-core";
import type { EntityId } from "foundry-auth";
import type { SubjectReference } from "foundry-governance";
import type {
  NewOAuthConnection,
  OAuthAuthorizationFlow,
  OAuthAuthorizationFlowRepository,
  OAuthConnection,
  OAuthConnectionRepository,
  OAuthConnectionTokenUpdate,
  OAuthProviderKey
} from "../../core/index.js";
import { oauth2AuthorizationFlowEntity, oauth2ConnectionEntity } from "../../entities.js";

export interface DataOAuth2Repositories {
  connections: OAuthConnectionRepository;
  authorizationFlows: OAuthAuthorizationFlowRepository;
}

export function createDataOAuth2Repositories(data: DataStore): DataOAuth2Repositories {
  return {
    connections: new DataOAuthConnectionRepository(data),
    authorizationFlows: new DataOAuthAuthorizationFlowRepository(data)
  };
}

export class DataOAuthConnectionRepository implements OAuthConnectionRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewOAuthConnection): Promise<OAuthConnection> {
    const existing = await this.findByProviderUser(input.providerKey, input.providerUserId);
    if (existing) {
      if (!sameSubject(existing.subject, input.subject)) {
        throw new ConflictError("OAuth account already linked");
      }
      const record = await this.data.repo(oauth2ConnectionEntity).update(existing.id, {
        subject: input.subject,
        providerType: input.providerType,
        accessTokenEncrypted: input.accessTokenEncrypted,
        refreshTokenEncrypted: input.refreshTokenEncrypted ?? null,
        loginEnabled: input.loginEnabled,
        scopes: input.scopes,
        updatedAt: now(),
        disabledAt: null
      });
      return mapConnectionRecord(record);
    }

    const record = await this.data.repo(oauth2ConnectionEntity).create({
      subject: input.subject,
      providerKey: input.providerKey,
      providerType: input.providerType,
      providerUserId: input.providerUserId,
      accessTokenEncrypted: input.accessTokenEncrypted,
      refreshTokenEncrypted: input.refreshTokenEncrypted ?? null,
      loginEnabled: input.loginEnabled,
      scopes: input.scopes,
      createdAt: now(),
      updatedAt: null,
      disabledAt: null
    });
    return mapConnectionRecord(record);
  }

  async findById(id: EntityId): Promise<OAuthConnection | null> {
    const record = await this.data.repo(oauth2ConnectionEntity).findById(id);
    return record && !record.disabledAt ? mapConnectionRecord(record) : null;
  }

  async findByProviderUser(providerKey: OAuthProviderKey, providerUserId: string): Promise<OAuthConnection | null> {
    const rows = await this.data.repo(oauth2ConnectionEntity).list({
      where: { providerKey, providerUserId, disabledAt: { isNull: true } },
      limit: 1
    });
    return rows[0] ? mapConnectionRecord(rows[0]) : null;
  }

  async listBySubject(subject: SubjectReference): Promise<OAuthConnection[]> {
    const rows = await this.data.repo(oauth2ConnectionEntity).list({
      where: { subject, disabledAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return rows.map(mapConnectionRecord);
  }

  async updateTokens(id: EntityId, input: OAuthConnectionTokenUpdate): Promise<OAuthConnection> {
    const record = await this.data.repo(oauth2ConnectionEntity).update(id, {
      accessTokenEncrypted: input.accessTokenEncrypted,
      refreshTokenEncrypted: input.refreshTokenEncrypted ?? null,
      scopes: input.scopes,
      updatedAt: now()
    });
    return mapConnectionRecord(record);
  }

  async setLoginEnabled(id: EntityId, enabled: boolean): Promise<OAuthConnection> {
    const record = await this.data.repo(oauth2ConnectionEntity).update(id, {
      loginEnabled: enabled,
      updatedAt: now()
    });
    return mapConnectionRecord(record);
  }

  async delete(id: EntityId): Promise<void> {
    const record = await this.data.repo(oauth2ConnectionEntity).findById(id);
    if (record) {
      await this.data.repo(oauth2ConnectionEntity).update(id, { disabledAt: now() });
    }
  }
}

type OAuthConnectionRecord = EntityRecord<typeof oauth2ConnectionEntity>;
type OAuthAuthorizationFlowRecord = EntityRecord<typeof oauth2AuthorizationFlowEntity>;

function mapConnectionRecord(record: OAuthConnectionRecord): OAuthConnection {
  return {
    id: record.id,
    subject: record.subject,
    providerKey: record.providerKey,
    providerType: record.providerType,
    providerUserId: record.providerUserId,
    accessTokenEncrypted: record.accessTokenEncrypted,
    refreshTokenEncrypted: record.refreshTokenEncrypted ?? undefined,
    loginEnabled: record.loginEnabled,
    scopes: record.scopes,
    createdAt: record.createdAt
  };
}

function sameSubject(left: SubjectReference, right: SubjectReference): boolean {
  return left.type === right.type && left.id === right.id;
}

function now(): string {
  return new Date().toISOString();
}

export class DataOAuthAuthorizationFlowRepository implements OAuthAuthorizationFlowRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Parameters<OAuthAuthorizationFlowRepository["create"]>[0]): Promise<OAuthAuthorizationFlow> {
    const record = await this.data.repo(oauth2AuthorizationFlowEntity).create({
      stateHash: input.stateHash,
      providerKey: input.providerKey,
      kind: input.kind,
      actorId: input.actorId ?? null,
      subjectKey: input.subjectKey,
      redirectUri: input.redirectUri,
      scopes: input.scopes,
      codeVerifierEncrypted: input.codeVerifierEncrypted,
      createdAt: now(),
      expiresAt: input.expiresAt,
      consumedAt: null
    });
    return mapAuthorizationFlowRecord(record);
  }

  async consume(stateHash: string, consumedAt: string): Promise<OAuthAuthorizationFlow | null> {
    const rows = await this.data.repo(oauth2AuthorizationFlowEntity).list({
      where: { stateHash, consumedAt: { isNull: true } },
      limit: 1
    });
    const record = rows[0];
    if (!record) return null;
    if (new Date(record.expiresAt).getTime() <= new Date(consumedAt).getTime()) {
      return null;
    }
    const updated = await this.data.repo(oauth2AuthorizationFlowEntity).update(record.id, { consumedAt });
    return mapAuthorizationFlowRecord(updated);
  }

  async countPending(): Promise<number> {
    return this.data.repo(oauth2AuthorizationFlowEntity).count({ consumedAt: { isNull: true } });
  }
}

function mapAuthorizationFlowRecord(record: OAuthAuthorizationFlowRecord): OAuthAuthorizationFlow {
  return {
    id: record.id,
    stateHash: record.stateHash,
    providerKey: record.providerKey,
    kind: record.kind,
    actorId: record.actorId ?? undefined,
    subjectKey: record.subjectKey,
    redirectUri: record.redirectUri,
    scopes: record.scopes,
    codeVerifierEncrypted: record.codeVerifierEncrypted,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    consumedAt: record.consumedAt ?? undefined
  };
}
