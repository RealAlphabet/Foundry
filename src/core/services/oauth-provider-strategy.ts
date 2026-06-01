import type { OAuthProvider, OAuthTokenSet, OAuthUserInfo } from "../types/index.js";

export interface OAuthAuthorizationRequest {
  redirectUri: string;
  state: string;
  scopes?: string[];
}

export interface OAuthCodeExchangeRequest {
  code: string;
  redirectUri: string;
}

export interface OAuthProviderStrategy {
  provider: OAuthProvider;
  getAuthorizationUrl(input: OAuthAuthorizationRequest): string;
  exchangeCodeForTokens(input: OAuthCodeExchangeRequest): Promise<OAuthTokenSet>;
  refreshTokens(refreshToken: string): Promise<OAuthTokenSet>;
  getUserInfo(tokens: OAuthTokenSet): Promise<OAuthUserInfo>;
}

export class OAuthProviderRegistry {
  private readonly strategies = new Map<string, OAuthProviderStrategy>();

  register(strategy: OAuthProviderStrategy): void {
    this.strategies.set(strategy.provider, strategy);
  }

  get(provider: string): OAuthProviderStrategy {
    const strategy = this.strategies.get(provider);
    if (!strategy) {
      throw new Error(`OAuth provider not registered: ${provider}`);
    }
    return strategy;
  }
}
