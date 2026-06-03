import type { OAuthProviderKey, OAuthProviderType, OAuthTokenSet, OAuthUserInfo } from "./types.js";

export interface OAuthAuthorizationRequest {
  redirectUri: string;
  state: string;
  scopes?: string[];
  codeChallenge?: string;
  codeChallengeMethod?: "S256";
}

export interface OAuthCodeExchangeRequest {
  code: string;
  redirectUri: string;
  codeVerifier?: string;
}

export interface OAuthProviderStrategy {
  providerKey: OAuthProviderKey;
  providerType: OAuthProviderType;
  allowedRedirectUris?: readonly string[];
  login?: {
    enabledByDefault?: boolean;
  };
  getAuthorizationUrl(input: OAuthAuthorizationRequest): string;
  exchangeCodeForTokens(input: OAuthCodeExchangeRequest): Promise<OAuthTokenSet>;
  refreshTokens(refreshToken: string): Promise<OAuthTokenSet>;
  getUserInfo(tokens: OAuthTokenSet): Promise<OAuthUserInfo>;
}

export class OAuthProviderRegistry {
  private readonly strategies = new Map<string, OAuthProviderStrategy>();

  register(strategy: OAuthProviderStrategy): void {
    assertProviderKey(strategy.providerKey);
    if (!strategy.providerType.trim()) {
      throw new Error("OAuth providerType must not be empty");
    }
    if (this.strategies.has(strategy.providerKey)) {
      throw new Error(`OAuth provider already registered: ${strategy.providerKey}`);
    }
    this.strategies.set(strategy.providerKey, strategy);
  }

  get(providerKey: string): OAuthProviderStrategy {
    const strategy = this.strategies.get(providerKey);
    if (!strategy) {
      throw new Error(`OAuth provider not registered: ${providerKey}`);
    }
    return strategy;
  }
}

function assertProviderKey(providerKey: string): void {
  if (!/^[a-zA-Z0-9._-]+$/.test(providerKey)) {
    throw new Error("OAuth providerKey must contain only letters, numbers, dots, underscores or dashes");
  }
}
