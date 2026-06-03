import type {
  ActionDefinition,
  AuthFlowManager,
  CaptchaProvider,
  EventBus,
  FoundryModule,
  FoundryRuntime,
  PasskeyAssertionVerifier,
  PasswordPolicy,
  SecurityPolicyMap,
  SimplePasswordPolicyOptions
} from "foundation-core";
import {
  AesGcmSecretCipher,
  Argon2PasswordHasher,
  AuthenticationService,
  BackupCodeChallengeVerifier,
  BackupCodeService,
  createAuthRoutes,
  createSecurityRoutes,
  createSessionRoutes,
  createTotpRoutes,
  NodeTokenService,
  OtplibTotpProvider,
  PasskeyChallengeVerifier,
  PasskeyService,
  PersistentEventBus,
  SecurityPolicyRegistry,
  SecurityService,
  SimplePasswordPolicy,
  SQLiteActionTransactionManager,
  SQLiteAuthFlowManager,
  SQLiteBackupCodeRepository,
  SQLiteConnection,
  SQLiteEventRepository,
  SQLitePasswordCredentialRepository,
  SQLitePasskeyRepository,
  SQLiteRateLimitStore,
  SQLiteSessionRepository,
  SQLiteTotpSecretRepository,
  SQLiteUserRepository,
  SystemClock,
  TotpChallengeVerifier,
  TotpService,
  type ApiDependencies
} from "foundation-core";
import { authDataEntities } from "./entities.js";

export interface AuthModuleOptions {
  databasePath?: string;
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
  users: SQLiteUserRepository;
  credentials: SQLitePasswordCredentialRepository;
  sessions: SQLiteSessionRepository;
  events: SQLiteEventRepository;
  totpSecrets: SQLiteTotpSecretRepository;
  authFlows: SQLiteAuthFlowManager;
  rateLimits: SQLiteRateLimitStore;
  backupCodes: SQLiteBackupCodeRepository;
  passkeys: SQLitePasskeyRepository;
  actionTransactions: SQLiteActionTransactionManager;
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
  const connection = new SQLiteConnection({ path: options.databasePath ?? "foundry-auth.sqlite" });
  const repositories = createAuthRepositories(connection);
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
      const services = createAuthServices(options, repositories, runtime);
      module.services = services;
      module.repositories = repositories;
      module.close = () => connection.close();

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

function createAuthRepositories(connection: SQLiteConnection): AuthModuleRepositories {
  return {
    users: new SQLiteUserRepository(connection.db),
    credentials: new SQLitePasswordCredentialRepository(connection.db),
    sessions: new SQLiteSessionRepository(connection.db),
    events: new SQLiteEventRepository(connection.db),
    totpSecrets: new SQLiteTotpSecretRepository(connection.db),
    authFlows: new SQLiteAuthFlowManager(connection.db),
    rateLimits: new SQLiteRateLimitStore(connection.db),
    backupCodes: new SQLiteBackupCodeRepository(connection.db),
    passkeys: new SQLitePasskeyRepository(connection.db),
    actionTransactions: new SQLiteActionTransactionManager(connection.db)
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
  events: SQLiteEventRepository,
  mount: AuthModuleOptions["mount"] = {}
): void {
  const deps: Pick<ApiDependencies, "auth" | "totp" | "backupCodes" | "passkeys" | "events"> = {
    auth: services.auth,
    totp: services.totp,
    backupCodes: services.backupCodes,
    passkeys: services.passkeys,
    events
  };
  runtime.mount(mount.auth ?? "/auth", createAuthRoutes(deps as ApiDependencies));
  runtime.mount(mount.sessions ?? "/sessions", createSessionRoutes(deps as ApiDependencies));
  runtime.mount(mount.totp ?? "/totp", createTotpRoutes(deps as ApiDependencies));
  runtime.mount(mount.security ?? "/security", createSecurityRoutes(deps as ApiDependencies));
}
