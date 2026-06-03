import type { EntityId, ISODateString } from "foundry-auth";

export type OAuthProvider = "google" | "discord" | (string & {});

export interface OAuthConnection {
  id: EntityId;
  userId: EntityId;
  provider: OAuthProvider;
  providerUserId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted?: string;
  scopes: string[];
  createdAt: ISODateString;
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
