import type { EntityId, ISODateString } from "foundry-auth";

export type OAuthProviderType = "google" | "discord" | (string & {});
export type OAuthProviderKey = string & {};

export interface OAuthConnection {
  id: EntityId;
  userId: EntityId;
  providerKey: OAuthProviderKey;
  providerType: OAuthProviderType;
  providerUserId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted?: string;
  loginEnabled: boolean;
  scopes: string[];
  createdAt: ISODateString;
}

export type OAuthAuthorizationKind = "link" | "login";

export interface OAuthAuthorizationFlow {
  id: EntityId;
  stateHash: string;
  providerKey: OAuthProviderKey;
  kind: OAuthAuthorizationKind;
  actorId?: EntityId;
  subjectKey: string;
  redirectUri: string;
  scopes: string[];
  codeVerifierEncrypted: string;
  createdAt: ISODateString;
  expiresAt: ISODateString;
  consumedAt?: ISODateString;
}

export interface OAuthUserInfo {
  providerUserId: string;
  email?: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
}

export interface OAuthTokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes: string[];
}
