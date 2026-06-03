import type {
  ActionTransactionManager,
  ActionDefinition,
  EventRepository,
  FoundryModule,
  FoundryRuntime
} from "foundation-core";
import type {
  AuthFlowManager,
  CaptchaProvider,
  RateLimitStore,
  PasswordPolicy,
  SecurityPolicyMap,
  SimplePasswordPolicyOptions
} from "./security/index.js";
import type {
  BackupCodeRepository,
  EventBus,
  PasskeyAssertionVerifier,
  PasskeyRepository,
  PasswordCredentialRepository,
  SessionRepository,
  TotpSecretRepository,
  UserRepository
} from "./core/index.js";
import {
  AuthenticationService,
  BackupCodeService,
  PasskeyService,
  PersistentEventBus,
  SystemClock,
  TotpService
} from "./core/index.js";
import {
  BackupCodeChallengeVerifier,
  PasskeyChallengeVerifier,
  SecurityPolicyRegistry,
  SecurityService,
  SimplePasswordPolicy,
  TotpChallengeVerifier
} from "./security/index.js";
import {
  AesGcmSecretCipher,
  Argon2PasswordHasher,
  NodeTokenService,
  OtplibTotpProvider
} from "./infrastructure/crypto/index.js";
import type { DataStore } from "foundry-data";
import {
  createAuthRoutes,
  createSecurityRoutes,
  createSessionRoutes,
  createTotpRoutes,
  type AuthApiDependencies
} from "./api/routes.js";
import { authDataEntities } from "./entities.js";
import {
  createDataAuthRepositories,
  type DataAuthRepositories
} from "./infrastructure/data/index.js";

export interface AuthModuleOptions {
  data?: DataStore;
  repositories?: Partial<DataAuthRepositories>;
  encryptionKey: Buffer;
  mount?: {
    auth?: string;
    sessions?: string;
    totp?: string;
    security?: string;
  };
  routes?: {
    enabled?: boolean;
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
}

export interface AuthModule extends FoundryModule {
  services?: AuthModuleServices;
  repositories?: AuthModuleRepositories;
  close?(): void;
}

export interface AuthModuleServices {
  auth: AuthenticationService;
  totp: TotpService;
  backupCodes: BackupCodeService;
  passkeys: PasskeyService;
  security: SecurityService;
  events: EventBus;
}

export interface AuthModuleRepositories {
  users: UserRepository;
  credentials: PasswordCredentialRepository;
  sessions: SessionRepository;
  events: EventRepository;
  totpSecrets: TotpSecretRepository;
  authFlows: AuthFlowManager;
  rateLimits: RateLimitStore;
  backupCodes: BackupCodeRepository;
  passkeys: PasskeyRepository;
  actionTransactions: ActionTransactionManager;
}

const AUTH_ACTIONS: ActionDefinition[] = [
  { name: "auth.register", consumeFlowOnSuccess: true },
  { name: "auth.login.password", consumeFlowOnSuccess: true },
  { name: "auth.session.revoke" },
  { name: "auth.flow.complete", security: false },
  { name: "auth.flow.complete:captcha", security: false },
  { name: "auth.flow.complete:totp", security: false },
  { name: "auth.flow.complete:backup_code", security: false },
  { name: "auth.flow.complete:passkey", security: false }
];

export function createAuthModule(options: AuthModuleOptions): AuthModule {
  const module: AuthModule = {
    name: "foundry-auth",
    version: "0.1.0",
    dependencies: [
      { name: "foundation-core", required: true },
      { name: "foundry-data", required: true }
    ],
    data: {
      entities: authDataEntities
    },
    actions: AUTH_ACTIONS,
    register(runtime: FoundryRuntime) {
      const repositories = createAuthRepositories(options, runtime);
      const services = createAuthServices(options, repositories, runtime);
      module.services = services;
      module.repositories = repositories;
      runtime.actions.setSecurity?.(services.security);

      runtime.services.auth = services.auth;
      runtime.services.totp = services.totp;
      runtime.services.backupCodes = services.backupCodes;
      runtime.services.passkeys = services.passkeys;
      runtime.services.security = services.security;
      runtime.services.events = services.events;

      runtime.repositories.users = repositories.users;
      runtime.repositories.credentials = repositories.credentials;
      runtime.repositories.sessions = repositories.sessions;
      runtime.repositories.events = repositories.events;
      runtime.repositories.totpSecrets = repositories.totpSecrets;
      runtime.repositories.authFlows = repositories.authFlows;
      runtime.repositories.rateLimits = repositories.rateLimits;
      runtime.repositories.backupCodes = repositories.backupCodes;
      runtime.repositories.passkeys = repositories.passkeys;
      runtime.repositories.actionTransactions = repositories.actionTransactions;

      if (options.routes?.enabled !== false) {
        mountAuthRoutes(runtime, services, repositories.events, options.mount);
      }
    }
  };
  return module;
}

function createAuthRepositories(options: AuthModuleOptions, runtime: FoundryRuntime): AuthModuleRepositories {
  const store = options.data ?? runtime.data?.store;
  if (!store) {
    throw new Error("Foundry Auth requires a FoundryDataRuntime or an explicit DataStore");
  }
  const defaults = createDataAuthRepositories(store);
  return {
    ...defaults,
    ...options.repositories
  };
}

function createAuthServices(
  options: AuthModuleOptions,
  repositories: AuthModuleRepositories,
  runtime: FoundryRuntime
): AuthModuleServices {
  const eventBus = new PersistentEventBus(repositories.events);
  const cipher = new AesGcmSecretCipher(options.encryptionKey);
  const totp = new TotpService(
    repositories.totpSecrets,
    new OtplibTotpProvider(),
    cipher,
    eventBus,
    repositories.passkeys,
    repositories.backupCodes
  );
  const backupCodes = new BackupCodeService(
    repositories.backupCodes,
    repositories.totpSecrets,
    new NodeTokenService(),
    eventBus
  );
  const passkeys = new PasskeyService(
    repositories.passkeys,
    repositories.totpSecrets,
    eventBus,
    options.passkeys?.assertionVerifier
  );
  const security =
    options.security?.service ??
    new SecurityService(
      options.security?.registry ?? new SecurityPolicyRegistry(options.security?.policies),
      new SystemClock(),
      options.security?.challengeTtlMs,
      options.security?.flowManager ?? repositories.authFlows,
      options.security?.captchaProviders,
      [
        new TotpChallengeVerifier(totp),
        new BackupCodeChallengeVerifier(backupCodes),
        new PasskeyChallengeVerifier(passkeys)
      ]
    );
  const passwordPolicy =
    options.passwordPolicy && "validate" in options.passwordPolicy
      ? options.passwordPolicy
      : new SimplePasswordPolicy(options.passwordPolicy);
  const auth = new AuthenticationService(
    repositories.users,
    repositories.credentials,
    repositories.sessions,
    new Argon2PasswordHasher(),
    new NodeTokenService(),
    eventBus,
    new SystemClock(),
    security,
    passwordPolicy,
    runtime.actions
  );

  return { auth, totp, backupCodes, passkeys, security, events: eventBus };
}

function mountAuthRoutes(
  runtime: FoundryRuntime,
  services: AuthModuleServices,
  events: EventRepository,
  mount: AuthModuleOptions["mount"] = {}
): void {
  const deps: AuthApiDependencies = {
    auth: services.auth,
    totp: services.totp,
    backupCodes: services.backupCodes,
    passkeys: services.passkeys,
    events
  };
  runtime.mount(mount.auth ?? "/auth", createAuthRoutes(deps));
  runtime.mount(mount.sessions ?? "/sessions", createSessionRoutes(deps));
  runtime.mount(mount.totp ?? "/totp", createTotpRoutes(deps));
  runtime.mount(mount.security ?? "/security", createSecurityRoutes(deps));
}
