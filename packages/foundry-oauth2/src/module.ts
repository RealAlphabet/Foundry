import type {
  FoundryModule,
  FoundryRuntime
} from "foundation-core";
import type { AccountLinkingPolicy, AuthenticationService, SessionIssuer } from "foundry-auth";
import { AesGcmSecretCipher } from "foundry-auth";
import type { EventBus } from "foundry-events";
import type { DataStore } from "foundry-data";
import type { OAuth2ActionPolicyMap } from "./actions.js";
import { createOAuth2ActionDefinitions } from "./actions.js";
import {
  OAuthProviderRegistry,
  OAuthService,
  type OAuthConnectionRepository,
  type OAuthProviderStrategy
} from "./core/index.js";
import { oauth2DataEntities } from "./entities.js";
import { createDataOAuth2Repositories } from "./infrastructure/data/index.js";
import { DiscordOAuthStrategy, GoogleOAuthStrategy, type OAuthClientConfig } from "./infrastructure/providers/index.js";
import { createOAuth2Routes } from "./routes.js";

export interface OAuth2ModuleOptions {
  data?: DataStore;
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
  login?: {
    accountLinkingPolicy?: AccountLinkingPolicy;
  };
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
      const sessionIssuer = runtime.services.sessionIssuer as SessionIssuer | undefined;
      const events = runtime.services.events as EventBus | undefined;
      if (!auth || !events || !sessionIssuer) {
        throw new Error("Foundry OAuth2 requires auth, sessionIssuer and events services");
      }
      const repositories = createOAuth2Repositories(options, runtime);

      const registry = createOAuthProviderRegistry(options);
      const oauth = new OAuthService(
        registry,
        repositories.connections,
        new AesGcmSecretCipher(options.encryptionKey),
        events,
        sessionIssuer,
        options.login?.accountLinkingPolicy
      );
      module.services = { oauth, providers: registry };
      module.repositories = repositories;

      runtime.services.oauth = oauth;
      runtime.services.oauth2 = oauth;
      runtime.repositories.oauthConnections = repositories.connections;

      if (options.routes?.enabled !== false) {
        runtime.mount(options.mountPath ?? "/oauth2", createOAuth2Routes({ auth, oauth, actions: runtime.actions }));
      }
    }
  };

  return module;
}

function createOAuth2Repositories(options: OAuth2ModuleOptions, runtime: FoundryRuntime): OAuth2ModuleRepositories {
  if (options.repositories?.connections) {
    return { connections: options.repositories.connections };
  }
  const store = options.data ?? runtime.data?.store;
  if (!store) {
    throw new Error("Foundry OAuth2 requires a FoundryDataRuntime or an explicit DataStore");
  }
  return createDataOAuth2Repositories(store);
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
