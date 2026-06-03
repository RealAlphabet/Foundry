import type {
  AuthenticationService,
  FoundryModule,
  FoundryRuntime,
  OAuthClientConfig,
  OAuthConnectionRepository,
  OAuthProviderStrategy
} from "foundation-core";
import type { EventBus } from "foundry-events";
import {
  AesGcmSecretCipher,
  DiscordOAuthStrategy,
  GoogleOAuthStrategy,
  OAuthProviderRegistry,
  OAuthService,
  SQLiteConnection,
  SQLiteOAuthConnectionRepository
} from "foundation-core";
import type { OAuth2ActionPolicyMap } from "./actions.js";
import { createOAuth2ActionDefinitions } from "./actions.js";
import { oauth2DataEntities } from "./entities.js";
import { createOAuth2Routes } from "./routes.js";

export interface OAuth2ModuleOptions {
  databasePath?: string;
  encryptionKey: Buffer;
  mountPath?: string;
  routes?: {
    enabled?: boolean;
  };
  providers?: OAuth2ProviderInput[];
  google?: OAuthClientConfig;
  discord?: OAuthClientConfig;
  repositories?: {
    connections?: OAuthConnectionRepository;
  };
  actionPolicies?: OAuth2ActionPolicyMap;
}

export type OAuth2ProviderInput = OAuthProviderStrategy | (() => OAuthProviderStrategy);

export interface OAuth2Module extends FoundryModule {
  services?: OAuth2ModuleServices;
  repositories?: OAuth2ModuleRepositories;
  close?(): void;
}

export interface OAuth2ModuleServices {
  oauth: OAuthService;
  providers: OAuthProviderRegistry;
}

export interface OAuth2ModuleRepositories {
  connections: OAuthConnectionRepository;
}

export function createOAuth2Module(options: OAuth2ModuleOptions): OAuth2Module {
  const connection = options.repositories?.connections
    ? undefined
    : new SQLiteConnection({ path: options.databasePath ?? "foundry-oauth2.sqlite" });
  const repositories: OAuth2ModuleRepositories = {
    connections: options.repositories?.connections ?? new SQLiteOAuthConnectionRepository(connection!.db)
  };

  const module: OAuth2Module = {
    name: "foundry-oauth2",
    version: "0.1.0",
    dependencies: [
      { name: "foundation-core", required: true },
      { name: "foundry-data", required: true }
    ],
    data: {
      entities: oauth2DataEntities
    },
    actions: createOAuth2ActionDefinitions(options.actionPolicies),
    register(runtime: FoundryRuntime) {
      const auth = runtime.services.auth as AuthenticationService | undefined;
      const events = runtime.services.events as EventBus | undefined;
      if (!auth || !events) {
        throw new Error("Foundry OAuth2 requires auth and events services");
      }

      const registry = createOAuthProviderRegistry(options);
      const oauth = new OAuthService(registry, repositories.connections, new AesGcmSecretCipher(options.encryptionKey), events);
      module.services = { oauth, providers: registry };
      module.repositories = repositories;
      module.close = () => connection?.close();

      runtime.services.oauth = oauth;
      runtime.services.oauth2 = oauth;
      runtime.repositories.oauthConnections = repositories.connections;

      if (options.routes?.enabled !== false) {
        runtime.mount(options.mountPath ?? "/oauth", createOAuth2Routes({ auth, oauth, actions: runtime.actions }));
      }
    }
  };

  return module;
}

function createOAuthProviderRegistry(options: OAuth2ModuleOptions): OAuthProviderRegistry {
  const registry = new OAuthProviderRegistry();
  if (options.google) {
    registry.register(new GoogleOAuthStrategy(options.google));
  }
  if (options.discord) {
    registry.register(new DiscordOAuthStrategy(options.discord));
  }
  for (const provider of options.providers ?? []) {
    registry.register(typeof provider === "function" ? provider() : provider);
  }
  return registry;
}
