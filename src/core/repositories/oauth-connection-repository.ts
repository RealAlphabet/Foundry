import type { EntityId, OAuthConnection, OAuthProvider } from "../types/index.js";

export interface NewOAuthConnection {
  userId: EntityId;
  provider: OAuthProvider;
  providerUserId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted?: string;
  scopes: string[];
}

export interface OAuthConnectionRepository {
  create(input: NewOAuthConnection): Promise<OAuthConnection>;
  findById(id: EntityId): Promise<OAuthConnection | null>;
  findByProviderUser(provider: OAuthProvider, providerUserId: string): Promise<OAuthConnection | null>;
  listByUserId(userId: EntityId): Promise<OAuthConnection[]>;
  delete(id: EntityId): Promise<void>;
}
