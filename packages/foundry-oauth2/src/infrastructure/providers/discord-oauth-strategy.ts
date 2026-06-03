import type {
  OAuthAuthorizationRequest,
  OAuthCodeExchangeRequest,
  OAuthProviderStrategy
} from "../../core/index.js";
import type { OAuthTokenSet, OAuthUserInfo } from "../../core/index.js";
import { getJson, postForm, requireProviderUserId, toTokenSet, type OAuthClientConfig } from "./oauth-http.js";

type DiscordTokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

type DiscordUserResponse = {
  id: string;
  username?: string;
  global_name?: string;
  email?: string;
  avatar?: string | null;
};

export class DiscordOAuthStrategy implements OAuthProviderStrategy {
  readonly providerType = "discord";
  readonly providerKey: string;
  readonly allowedRedirectUris?: readonly string[];
  readonly login?: OAuthProviderStrategy["login"];

  constructor(private readonly config: OAuthClientConfig) {
    this.providerKey = config.providerKey ?? "discord";
    this.allowedRedirectUris = config.allowedRedirectUris;
    this.login = config.login;
  }

  getAuthorizationUrl(input: OAuthAuthorizationRequest): string {
    const url = new URL("https://discord.com/oauth2/authorize");
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", input.state);
    url.searchParams.set("scope", (input.scopes ?? this.config.defaultScopes ?? ["identify", "email"]).join(" "));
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
    const raw = await postForm<DiscordTokenResponse>("https://discord.com/api/oauth2/token", body);
    return toTokenSet(raw);
  }

  async refreshTokens(refreshToken: string): Promise<OAuthTokenSet> {
    const raw = await postForm<DiscordTokenResponse>("https://discord.com/api/oauth2/token", {
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    });
    return toTokenSet(raw);
  }

  async getUserInfo(tokens: OAuthTokenSet): Promise<OAuthUserInfo> {
    const raw = await getJson<DiscordUserResponse>(
      "https://discord.com/api/users/@me",
      tokens.accessToken
    );
    const avatarUrl = raw.avatar
      ? `https://cdn.discordapp.com/avatars/${raw.id}/${raw.avatar}.png`
      : undefined;

    return requireProviderUserId({
      providerUserId: raw.id,
      email: raw.email,
      username: raw.username,
      displayName: raw.global_name ?? raw.username,
      avatarUrl
    });
  }
}

export function createDiscordOAuth2Provider(config: OAuthClientConfig): DiscordOAuthStrategy {
  return new DiscordOAuthStrategy(config);
}
