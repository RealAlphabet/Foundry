export * from "./actions.js";
export * from "./entities.js";
export * from "./module.js";
export * from "./routes.js";

export {
  DiscordOAuthStrategy,
  GoogleOAuthStrategy,
  OAuthProviderRegistry,
  OAuthService
} from "foundation-core";

export type {
  CompleteOAuthInput,
  OAuthAuthorizationRequest,
  OAuthClientConfig,
  OAuthCodeExchangeRequest,
  OAuthConnection,
  OAuthConnectionRepository,
  OAuthProvider,
  OAuthProviderStrategy,
  OAuthTokenSet,
  OAuthUserInfo
} from "foundation-core";
