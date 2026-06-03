import type {
  ActionAclPipelinePort,
  ActionDefinition,
  EventRepository,
  FoundryKernel,
  FoundryObservability,
} from "foundation-core";
import {
  createEventRoutes,
  createFoundryKernel,
  errorMiddleware
} from "foundation-core";
import {
  createAuthModule,
  requireAuth,
  type AuthFlowManager,
  type AuthActionName,
  type AuthActionOptions,
  type AuthModule,
  type CaptchaProvider,
  type PasskeyAssertionVerifier,
  type PasswordPolicy,
  type SecurityPolicyMap,
  type SecurityPolicyRegistry,
  type SecurityService,
  type SimplePasswordPolicyOptions
} from "foundry-auth";
import { FoundryDataRuntime, SQLiteDataStore, type DataStore } from "foundry-data";
import {
  createOAuth2Module,
  type OAuth2ConnectionPolicy,
  type OAuth2LoginPolicy,
  type OAuth2ProvisioningPolicy,
  type OAuth2ActionPolicyMap,
  type OAuth2ActionOptionsMap,
  type OAuth2Module,
  type OAuth2ProviderInput,
  type OAuth2UserProvisioner,
  type OAuthClientConfig
} from "foundry-oauth2";
import type { PolicyEngine } from "foundry-policy";

export interface FoundryIdentityPresetOptions {
  databasePath: string;
  encryptionKey: Buffer;
  observability?: Partial<FoundryObservability>;
  actions?: {
    definitions?: ActionDefinition[];
    policies?: PolicyEngine;
    acl?: ActionAclPipelinePort;
  };
  data?: {
    store?: DataStore;
    runtime?: FoundryDataRuntime;
    migrateOnRegister?: boolean;
  };
  security?: {
    policies?: SecurityPolicyMap;
    registry?: SecurityPolicyRegistry;
    service?: SecurityService;
    flowManager?: AuthFlowManager;
    captchaProviders?: CaptchaProvider[];
    challengeTtlMs?: number;
  };
  auth?: {
    actions?: Partial<Record<AuthActionName, AuthActionOptions>>;
  };
  passkeys?: {
    assertionVerifier?: PasskeyAssertionVerifier;
  };
  session?: {
    ttlMs?: number;
  };
  passwordPolicy?: PasswordPolicy | SimplePasswordPolicyOptions;
  oauth2?: {
    mountPath?: string;
    providers?: OAuth2ProviderInput[];
    google?: OAuthClientConfig;
    discord?: OAuthClientConfig;
    allowedRedirectUris?: readonly string[];
    authorizationFlowTtlMs?: number;
    actionPolicies?: OAuth2ActionPolicyMap;
    actions?: OAuth2ActionOptionsMap;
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
  };
}

export interface FoundryIdentityPreset extends FoundryKernel {
  authModule: AuthModule;
  oauth2Module: OAuth2Module;
}

export async function createFoundryIdentityPreset(options: FoundryIdentityPresetOptions): Promise<FoundryIdentityPreset> {
  const store = options.data?.store ?? new SQLiteDataStore({ path: options.databasePath });
  const dataRuntime =
    options.data?.runtime ??
    new FoundryDataRuntime({
      store,
      migrateOnRegister: options.data?.migrateOnRegister
    });
  const kernel = createFoundryKernel({
    observability: options.observability,
    actions: {
      definitions: options.actions?.definitions,
      policies: options.actions?.policies,
      acl: options.actions?.acl
    },
    data: { runtime: dataRuntime }
  });

  const authModule = createAuthModule({
    encryptionKey: options.encryptionKey,
    actions: options.auth?.actions,
    security: options.security,
    passkeys: options.passkeys,
    session: options.session,
    passwordPolicy: options.passwordPolicy
  });
  await kernel.register(authModule);

  const oauth2Module = createOAuth2Module({
    encryptionKey: options.encryptionKey,
    mountPath: options.oauth2?.mountPath ?? "/oauth2",
    providers: options.oauth2?.providers,
    google: options.oauth2?.google,
    discord: options.oauth2?.discord,
    allowedRedirectUris: options.oauth2?.allowedRedirectUris,
    authorizationFlowTtlMs: options.oauth2?.authorizationFlowTtlMs,
    actions: options.oauth2?.actions,
    actionPolicies: options.oauth2?.actionPolicies,
    login: options.oauth2?.login,
    connection: options.oauth2?.connection,
    provisioning: options.oauth2?.provisioning
  });
  await kernel.register(oauth2Module);

  kernel.runtime.mount(
    "/events",
    createEventRoutes({
      events: authModule.repositories!.events as EventRepository,
      guard: requireAuth(authModule.services!.auth)
    })
  );
  kernel.app.use(errorMiddleware);

  return {
    ...kernel,
    authModule,
    oauth2Module,
    close() {
      void store.close?.();
    }
  };
}
