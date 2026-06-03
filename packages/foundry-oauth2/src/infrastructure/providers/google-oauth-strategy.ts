import type {
  OAuthAuthorizationRequest,
  OAuthCodeExchangeRequest,
  OAuthProviderStrategy
} from "../../core/index.js";
import type { OAuthTokenSet, OAuthUserInfo } from "../../core/index.js";
import { getJson, postForm, requireProviderUserId, toTokenSet, type OAuthClientConfig } from "./oauth-http.js";

type GoogleTokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

type GoogleUserResponse = {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
};

export class GoogleOAuthStrategy implements OAuthProviderStrategy {
  readonly providerType = "google";
  readonly providerKey: string;
  readonly allowedRedirectUris?: readonly string[];
  readonly login?: OAuthProviderStrategy["login"];

  constructor(private readonly config: OAuthClientConfig) {
    this.providerKey = config.providerKey ?? "google";
    this.allowedRedirectUris = config.allowedRedirectUris;
    this.login = config.login;
  }

  getAuthorizationUrl(input: OAuthAuthorizationRequest): string {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", input.state);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set(
      "scope",
      (input.scopes ?? this.config.defaultScopes ?? ["openid", "email", "profile"]).join(" ")
    );
    if (input.codeChallenge) {
      url.searchParams.set("code_challenge", input.codeChallenge);
      url.searchParams.set("code_challenge_method", input.codeChallengeMethod ?? "S256");
    }
    return url.toString();
  }

  async exchangeCodeForTokens(input: OAuthCodeExchangeRequest): Promise<OAuthTokenSet> {
    const body: Record<string, string> = {
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code"
    };
    if (input.codeVerifier) {
      body.code_verifier = input.codeVerifier;
    }
    const raw = await postForm<GoogleTokenResponse>("https://oauth2.googleapis.com/token", body);
    return toTokenSet(raw);
  }

  async refreshTokens(refreshToken: string): Promise<OAuthTokenSet> {
    const raw = await postForm<GoogleTokenResponse>("https://oauth2.googleapis.com/token", {
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    });
    return toTokenSet(raw);
  }

  async getUserInfo(tokens: OAuthTokenSet): Promise<OAuthUserInfo> {
    const raw = await getJson<GoogleUserResponse>(
      "https://openidconnect.googleapis.com/v1/userinfo",
      tokens.accessToken
    );
    return requireProviderUserId({
      providerUserId: raw.sub,
      email: raw.email,
      displayName: raw.name,
      avatarUrl: raw.picture
    });
  }
}

export function createGoogleOAuth2Provider(config: OAuthClientConfig): GoogleOAuthStrategy {
  return new GoogleOAuthStrategy(config);
}
