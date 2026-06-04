import type { SubjectReference } from "foundry-governance";
import type { OAuth2EntityId } from "./ports.js";
import type {
  OAuthAuthorizationFlow,
  OAuthAuthorizationKind,
  OAuthConnection,
  OAuthProviderKey,
  OAuthProviderType
} from "./types.js";

export interface NewOAuthConnection {
  subject: SubjectReference;
  providerKey: OAuthProviderKey;
  providerType: OAuthProviderType;
  providerUserId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted?: string;
  loginEnabled: boolean;
  scopes: string[];
}

export interface OAuthConnectionRepository {
  create(input: NewOAuthConnection): Promise<OAuthConnection>;
  findById(id: OAuth2EntityId): Promise<OAuthConnection | null>;
  findByProviderUser(providerKey: OAuthProviderKey, providerUserId: string): Promise<OAuthConnection | null>;
  listBySubject(subject: SubjectReference): Promise<OAuthConnection[]>;
  updateTokens(id: OAuth2EntityId, input: OAuthConnectionTokenUpdate): Promise<OAuthConnection>;
  setLoginEnabled(id: OAuth2EntityId, enabled: boolean): Promise<OAuthConnection>;
  delete(id: OAuth2EntityId): Promise<void>;
}

export interface OAuthConnectionTokenUpdate {
  accessTokenEncrypted: string;
  refreshTokenEncrypted?: string;
  scopes: string[];
}

export interface NewOAuthAuthorizationFlow {
  stateHash: string;
  providerKey: OAuthProviderKey;
  kind: OAuthAuthorizationKind;
  actorId?: OAuth2EntityId;
  subjectKey: string;
  redirectUri: string;
  scopes: string[];
  codeVerifierEncrypted: string;
  expiresAt: string;
}

export interface OAuthAuthorizationFlowRepository {
  create(input: NewOAuthAuthorizationFlow): Promise<OAuthAuthorizationFlow>;
  consume(stateHash: string, consumedAt: string): Promise<OAuthAuthorizationFlow | null>;
  countPending?(): Promise<number>;
}
