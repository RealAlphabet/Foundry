import express, { type Express } from "express";
import { createApp } from "./api/app.js";
import type { FoundryModule, FoundryRuntime } from "./foundry-module.js";
import { FoundryModuleRegistry, isRegisterablePolicyRegistry } from "./foundry-module-registry.js";
import {
  ActionPipeline,
  type ActionAclPipelinePort,
  type ActionDefinition,
  type ActionTransactionManager
} from "./core/actions/index.js";
import { FoundryDataRuntime, SQLiteDataStore, type DataStore } from "foundry-data";
import { PolicyRegistry, type PolicyEngine } from "foundry-policy";
import { createNoopObservability, type FoundryObservability } from "foundry-observability";
import {
  AuthenticationService,
  OAuthProviderRegistry,
  OAuthService,
  PersistentEventBus,
  SystemClock,
  TotpService,
  BackupCodeService,
  NotificationService,
  PasskeyService,
  SecurityPolicyRegistry,
  SecurityService,
  SimplePasswordPolicy,
  BackupCodeChallengeVerifier,
  PasskeyChallengeVerifier,
  TotpChallengeVerifier,
  type AuthFlowManager,
  type CaptchaProvider,
  type PasskeyAssertionVerifier,
  type PasswordPolicy,
  type SecurityPolicyMap,
  type SimplePasswordPolicyOptions
} from "./core/services/index.js";
import {
  AesGcmSecretCipher,
  Argon2PasswordHasher,
  NodeTokenService,
  OtplibTotpProvider
} from "./infrastructure/crypto/index.js";
import {
  DiscordOAuthStrategy,
  GoogleOAuthStrategy,
  type OAuthClientConfig
} from "./infrastructure/oauth/index.js";
import {
  SQLiteConnection,
  SQLiteAuthFlowManager,
  SQLiteBackupCodeRepository,
  SQLiteEventRepository,
  SQLiteNotificationRepository,
  SQLiteOAuthConnectionRepository,
  SQLitePasswordCredentialRepository,
  SQLitePasskeyRepository,
  SQLiteRateLimitStore,
  SQLiteSessionRepository,
  SQLiteActionTransactionManager,
  SQLiteTotpSecretRepository,
  SQLiteUserRepository
} from "./infrastructure/sqlite/index.js";

export interface FoundationCoreOptions {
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
  passkeys?: {
    assertionVerifier?: PasskeyAssertionVerifier;
  };
  passwordPolicy?: PasswordPolicy | SimplePasswordPolicyOptions;
  oauth?: {
    google?: OAuthClientConfig;
    discord?: OAuthClientConfig;
  };
}

export interface FoundryKernelOptions {
  databasePath?: string;
  observability?: Partial<FoundryObservability>;
  actions?: {
    definitions?: ActionDefinition[];
    policies?: PolicyEngine;
    acl?: ActionAclPipelinePort;
    transactionManager?: ActionTransactionManager;
  };
  data?: {
    store?: DataStore;
    runtime?: FoundryDataRuntime;
    migrateOnRegister?: boolean;
  };
}

export interface FoundryKernel {
  app: Express;
  runtime: FoundryRuntime;
  register(module: FoundryModule): Promise<void>;
  modules: FoundryModuleRegistry;
  services: Record<string, unknown>;
  repositories: Record<string, unknown>;
  actions: ActionPipeline;
  observability: FoundryObservability;
  data?: FoundryDataRuntime;
  close(): void;
}

export function createFoundryKernel(options: FoundryKernelOptions = {}): FoundryKernel {
  const observability = createNoopObservability(options.observability);
  const policyEngine = options.actions?.policies ?? new PolicyRegistry();
  const sqlite = options.databasePath ? new SQLiteConnection({ path: options.databasePath }) : undefined;
  const dataRuntime =
    options.data?.runtime ??
    (options.data?.store || sqlite
      ? new FoundryDataRuntime({
          store: options.data?.store ?? new SQLiteDataStore(sqlite!.db),
          migrateOnRegister: options.data?.migrateOnRegister
        })
      : undefined);
  const actionTransactions = sqlite ? new SQLiteActionTransactionManager(sqlite.db) : undefined;
  const actions = new ActionPipeline({
    observability,
    policies: policyEngine,
    acl: options.actions?.acl,
    transactionManager: options.actions?.transactionManager ?? actionTransactions,
    definitions: options.actions?.definitions
  });
  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => res.json({ ok: true }));

  const runtime: FoundryRuntime = {
    app,
    observability,
    actions,
    data: dataRuntime,
    services: { actions },
    repositories: actionTransactions ? { actionTransactions } : {},
    mount(path, router) {
      app.use(path, router);
    }
  };
  const providedDependencies = ["foundation-core", "foundry-policy", "foundry-acl"];
  if (dataRuntime) providedDependencies.push("foundry-data");
  const modules = new FoundryModuleRegistry({
    runtime,
    policies: isRegisterablePolicyRegistry(policyEngine) ? policyEngine : undefined,
    acl: {
      rules: isRegisterableAclRuleRegistry(options.actions?.acl?.engine) ? options.actions.acl.engine : undefined,
      loaders: isRegisterableAclResourceLoaderRegistry(options.actions?.acl?.resources) ? options.actions.acl.resources : undefined
    },
    providedDependencies
  });
  runtime.modules = modules;

  return {
    app,
    runtime,
    register(module: FoundryModule) {
      return modules.register(module);
    },
    modules,
    services: runtime.services,
    repositories: runtime.repositories,
    actions,
    observability,
    data: dataRuntime,
    close() {
      sqlite?.close();
      if (!sqlite) void dataRuntime?.store.close?.();
    }
  };
}

export function createFoundryIdentityPreset(options: FoundationCoreOptions) {
  const observability = createNoopObservability(options.observability);
  const policyEngine = options.actions?.policies ?? new PolicyRegistry();
  const sqlite = new SQLiteConnection({ path: options.databasePath });
  const dataRuntime =
    options.data?.runtime ??
    new FoundryDataRuntime({
      store: options.data?.store ?? new SQLiteDataStore(sqlite.db),
      migrateOnRegister: options.data?.migrateOnRegister
    });
  const users = new SQLiteUserRepository(sqlite.db);
  const credentials = new SQLitePasswordCredentialRepository(sqlite.db);
  const sessions = new SQLiteSessionRepository(sqlite.db);
  const events = new SQLiteEventRepository(sqlite.db);
  const oauthConnections = new SQLiteOAuthConnectionRepository(sqlite.db);
  const totpSecrets = new SQLiteTotpSecretRepository(sqlite.db);
  const notifications = new SQLiteNotificationRepository(sqlite.db);
  const authFlows = new SQLiteAuthFlowManager(sqlite.db);
  const rateLimits = new SQLiteRateLimitStore(sqlite.db);
  const backupCodes = new SQLiteBackupCodeRepository(sqlite.db);
  const passkeys = new SQLitePasskeyRepository(sqlite.db);
  const actionTransactions = new SQLiteActionTransactionManager(sqlite.db);

  const eventBus = new PersistentEventBus(events);
  const cipher = new AesGcmSecretCipher(options.encryptionKey);
  const totp = new TotpService(
    totpSecrets,
    new OtplibTotpProvider(),
    cipher,
    eventBus,
    passkeys,
    backupCodes
  );
  const backupCodeService = new BackupCodeService(
    backupCodes,
    totpSecrets,
    new NodeTokenService(),
    eventBus
  );
  const passkeyService = new PasskeyService(
    passkeys,
    totpSecrets,
    eventBus,
    options.passkeys?.assertionVerifier
  );
  const security =
    options.security?.service ??
    new SecurityService(
      options.security?.registry ?? new SecurityPolicyRegistry(options.security?.policies),
      new SystemClock(),
      options.security?.challengeTtlMs,
      options.security?.flowManager ?? authFlows,
      options.security?.captchaProviders,
      [
        new TotpChallengeVerifier(totp),
        new BackupCodeChallengeVerifier(backupCodeService),
        new PasskeyChallengeVerifier(passkeyService)
      ]
    );
  const passwordPolicy =
    options.passwordPolicy && "validate" in options.passwordPolicy
      ? options.passwordPolicy
      : new SimplePasswordPolicy(options.passwordPolicy);
  const actions = new ActionPipeline({
    observability,
    security,
    policies: policyEngine,
    acl: options.actions?.acl,
    transactionManager: actionTransactions,
    definitions: [
      { name: "auth.register", consumeFlowOnSuccess: true },
      { name: "auth.login.password", consumeFlowOnSuccess: true },
      { name: "auth.session.revoke" },
      { name: "auth.flow.complete", security: false },
      { name: "auth.flow.complete:captcha", security: false },
      { name: "auth.flow.complete:totp", security: false },
      { name: "auth.flow.complete:backup_code", security: false },
      { name: "auth.flow.complete:passkey", security: false },
      ...(options.actions?.definitions ?? [])
    ]
  });
  const auth = new AuthenticationService(
    users,
    credentials,
    sessions,
    new Argon2PasswordHasher(),
    new NodeTokenService(),
    eventBus,
    new SystemClock(),
    security,
    passwordPolicy,
    actions
  );

  const registry = new OAuthProviderRegistry();
  if (options.oauth?.google) {
    registry.register(new GoogleOAuthStrategy(options.oauth.google));
  }
  if (options.oauth?.discord) {
    registry.register(new DiscordOAuthStrategy(options.oauth.discord));
  }

  const oauth = new OAuthService(registry, oauthConnections, cipher, eventBus);
  const notificationService = new NotificationService(notifications);
  const app = createApp({
    auth,
    oauth,
    totp,
    events,
    backupCodes: backupCodeService,
    passkeys: passkeyService
  });

  const runtimeServices = {
    auth,
    oauth,
    totp,
    backupCodes: backupCodeService,
    passkeys: passkeyService,
    notifications: notificationService,
    events: eventBus,
    security,
    actions
  };
  const runtimeRepositories = {
    users,
    credentials,
    sessions,
    events,
    oauthConnections,
    totpSecrets,
    notifications,
    authFlows,
    rateLimits,
    backupCodes,
    passkeys,
    actionTransactions
  };
  const runtime: FoundryRuntime = {
    app,
    observability,
    actions,
    data: dataRuntime,
    services: runtimeServices,
    repositories: runtimeRepositories,
    mount(path, router) {
      app.use(path, router);
    }
  };
  const modules = new FoundryModuleRegistry({
    runtime,
    policies: isRegisterablePolicyRegistry(policyEngine) ? policyEngine : undefined,
    acl: {
      rules: isRegisterableAclRuleRegistry(options.actions?.acl?.engine) ? options.actions.acl.engine : undefined,
      loaders: isRegisterableAclResourceLoaderRegistry(options.actions?.acl?.resources) ? options.actions.acl.resources : undefined
    },
    providedDependencies: ["foundation-core", "foundry-data", "foundry-policy", "foundry-acl"]
  });
  runtime.modules = modules;

  return {
    app,
    close: () => sqlite.close(),
    register(module: FoundryModule) {
      return modules.register(module);
    },
    modules,
    repositories: runtimeRepositories,
    services: runtimeServices,
    actions
  };
}

export function createFoundationCore(options: FoundationCoreOptions) {
  return createFoundryIdentityPreset(options);
}

function isRegisterableAclRuleRegistry(value: unknown): value is { register(rule: unknown): void } {
  return Boolean(value && typeof (value as { register?: unknown }).register === "function");
}

function isRegisterableAclResourceLoaderRegistry(value: unknown): value is { register(loader: unknown): void } {
  return Boolean(value && typeof (value as { register?: unknown }).register === "function");
}
