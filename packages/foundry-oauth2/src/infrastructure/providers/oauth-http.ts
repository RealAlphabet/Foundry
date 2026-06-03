import type { OAuthTokenSet, OAuthUserInfo } from "../../core/index.js";

export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
  providerKey?: string;
  defaultScopes?: string[];
  allowedRedirectUris?: readonly string[];
  login?: {
    enabledByDefault?: boolean;
  };
}

export async function postForm<T>(url: string, body: Record<string, string>): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body)
  });

  if (!response.ok) {
    throw new Error(`OAuth request failed with status ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export async function getJson<T>(url: string, accessToken: string): Promise<T> {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}` }
  });

  if (!response.ok) {
    throw new Error(`OAuth user info failed with status ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export function toTokenSet(raw: {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}): OAuthTokenSet {
  return {
    accessToken: raw.access_token,
    refreshToken: raw.refresh_token,
    expiresAt: raw.expires_in
      ? new Date(Date.now() + raw.expires_in * 1000).toISOString()
      : undefined,
    scopes: raw.scope ? raw.scope.split(" ") : []
  };
}

export function requireProviderUserId(userInfo: OAuthUserInfo): OAuthUserInfo {
  if (!userInfo.providerUserId) {
    throw new Error("OAuth profile did not include a provider user id");
  }
  return userInfo;
}
