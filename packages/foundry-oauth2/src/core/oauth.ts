import type { SubjectReference } from "foundry-governance";
import type { OAuth2EntityId, OAuth2ISODateString } from "./ports.js";

export type OAuthProviderType = "google" | "discord" | (string & {});
export type OAuthProviderKey = string & {};

export interface OAuthConnection {
  id: OAuth2EntityId;
  subject: SubjectReference;
  providerKey: OAuthProviderKey;
  providerType: OAuthProviderType;
  providerUserId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted?: string;
  loginEnabled: boolean;
  scopes: string[];
  createdAt: OAuth2ISODateString;
}

export type OAuthAuthorizationKind = "link" | "login";

export interface OAuthAuthorizationFlow {
  id: OAuth2EntityId;
  stateHash: string;
  providerKey: OAuthProviderKey;
  kind: OAuthAuthorizationKind;
  actorId?: OAuth2EntityId;
  subjectKey: string;
  redirectUri: string;
  scopes: string[];
  codeVerifierEncrypted: string;
  createdAt: OAuth2ISODateString;
  expiresAt: OAuth2ISODateString;
  consumedAt?: OAuth2ISODateString;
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
