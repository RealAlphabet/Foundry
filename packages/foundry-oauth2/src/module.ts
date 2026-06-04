import type {
  FoundryModule,
  FoundryRuntime
} from "foundation-core";
import { AesGcmSecretCipher } from "foundry-crypto";
import type { EventBus } from "foundry-events";
import type { DataStore } from "foundry-data";
import type { OAuth2ActionOptionsMap, OAuth2ActionPolicyMap } from "./actions.js";
import { createOAuth2ActionDefinitions, oauth2ActionOptionsFromPolicies } from "./actions.js";
import {
  OAuthProviderRegistry,
  OAuthService,
  type OAuth2SessionIssuer,
  type OAuth2ConnectionPolicy,
  type OAuth2LoginPolicy,
  type OAuth2ProvisioningPolicy,
  type OAuth2UserProvisioner,
  type OAuthAuthorizationFlowRepository,
  type OAuthConnectionRepository,
  type OAuthProviderStrategy
} from "./core/index.js";
import { oauth2DataEntities } from "./entities.js";
import { oauth2GovernanceResources } from "./governance.js";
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
  allowedRedirectUris?: readonly string[];
  authorizationFlowTtlMs?: number;
  repositories?: {
    connections?: OAuthConnectionRepository;
    authorizationFlows?: OAuthAuthorizationFlowRepository;
  };
  actions?: OAuth2ActionOptionsMap;
  actionPolicies?: OAuth2ActionPolicyMap;
  login?: {
    policy?: OAuth2LoginPolicy;
  };
  connection?: {
    policy?: OAuth2ConnectionPolicy;
  };
  provisioning?: {
    policy?: OAuth2ProvisioningPolicy;
    userProvisioner?: OAuth2UserProvisioner;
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
  authorizationFlows: OAuthAuthorizationFlowRepository;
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
    governance: {
      resources: oauth2GovernanceResources
    },
    actions: createOAuth2ActionDefinitions(options.actions ?? oauth2ActionOptionsFromPolicies(options.actionPolicies)),
    register(runtime: FoundryRuntime) {
      const sessionIssuer = runtime.services.sessionIssuer as OAuth2SessionIssuer | undefined;
      const events = (runtime.services.outboxPublisher ?? runtime.services.events) as EventBus | undefined;
      if (!events || !sessionIssuer) {
        throw new Error("Foundry OAuth2 requires sessionIssuer and events services");
      }
      const repositories = createOAuth2Repositories(options, runtime);

      const registry = createOAuthProviderRegistry(options);
      const oauth = new OAuthService(
        registry,
        repositories.connections,
        repositories.authorizationFlows,
        new AesGcmSecretCipher(options.encryptionKey),
        events,
        sessionIssuer,
        {
          connection: options.connection?.policy,
          login: options.login?.policy,
          provisioning: options.provisioning?.policy
        },
        options.provisioning?.userProvisioner,
        {
          allowedRedirectUris: options.allowedRedirectUris,
          authorizationFlowTtlMs: options.authorizationFlowTtlMs,
          observability: {
            metrics: runtime.observability.metrics
          }
        }
      );
      module.services = { oauth, providers: registry };
      module.repositories = repositories;

      runtime.services.oauth = oauth;
      runtime.services.oauth2 = oauth;
      runtime.repositories.oauthConnections = repositories.connections;

      if (options.routes?.enabled !== false) {
        runtime.mount(options.mountPath ?? "/oauth2", createOAuth2Routes({
          authGuard: requireHttpAuthGuard(runtime),
          subjectResolver: requireHttpSubjectResolver(runtime),
          oauth,
          actions: runtime.actions
        }));
      }
    }
  };

  return module;
}

function requireHttpAuthGuard(runtime: FoundryRuntime) {
  if (!runtime.http.authGuard) {
    throw new Error("Foundry OAuth2 routes require runtime.http.authGuard");
  }
  return runtime.http.authGuard;
}

function requireHttpSubjectResolver(runtime: FoundryRuntime) {
  if (!runtime.http.subjectResolver) {
    throw new Error("Foundry OAuth2 routes require runtime.http.subjectResolver");
  }
  return runtime.http.subjectResolver;
}

function createOAuth2Repositories(options: OAuth2ModuleOptions, runtime: FoundryRuntime): OAuth2ModuleRepositories {
  const store = options.data ?? runtime.data?.store;
  if (options.repositories?.connections && options.repositories.authorizationFlows) {
    return {
      connections: options.repositories.connections,
      authorizationFlows: options.repositories.authorizationFlows
    };
  }
  if (!store && (!options.repositories?.connections || !options.repositories.authorizationFlows)) {
    throw new Error("Foundry OAuth2 requires a FoundryDataRuntime or an explicit DataStore");
  }
  const dataRepositories = store ? createDataOAuth2Repositories(store) : undefined;
  return {
    connections: options.repositories?.connections ?? dataRepositories!.connections,
    authorizationFlows: options.repositories?.authorizationFlows ?? dataRepositories!.authorizationFlows
  };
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
