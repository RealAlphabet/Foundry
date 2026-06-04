import type {
  ActionAclMode,
  ActionCheck,
  ActionTransactionManager,
  ActionDefinition,
  ActionHooks,
  EventRepository,
  FoundryModule,
  FoundryRuntime
} from "foundation-core";
import type { PolicySet } from "foundry-policy";
import type {
  AuthFlowManager,
  CaptchaProvider,
  RateLimitStore,
  PasswordPolicy,
  SecurityServiceOptions,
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
  AuthMethodRegistry,
  BackupCodeService,
  DefaultSessionIssuer,
  PasskeyLoginProvider,
  PasskeyService,
  PersistentEventBus,
  type AuthMethodProvider,
  type SessionIssuer,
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
import { authGovernanceResources } from "./governance.js";
import {
  createDataAuthRepositories,
  type DataAuthRepositories
} from "./infrastructure/data/index.js";
import { requireAuth } from "./api/middlewares.js";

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
    challengeMode?: SecurityServiceOptions["challengeMode"];
  };
  passkeys?: {
    assertionVerifier?: PasskeyAssertionVerifier;
  };
  session?: {
    ttlMs?: number;
  };
  methods?: AuthMethodProvider[];
  passwordPolicy?: PasswordPolicy | SimplePasswordPolicyOptions;
  actions?: Partial<Record<AuthActionName, AuthActionOptions>>;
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
  sessionIssuer: SessionIssuer;
  methods: AuthMethodRegistry;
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

export const authActionNames = {
  register: "auth.register",
  loginPassword: "auth.login.password",
  loginPasskey: "auth.login.passkey",
  sessionRevoke: "auth.session.revoke",
  flowComplete: "auth.flow.complete",
  flowCompleteCaptcha: "auth.flow.complete:captcha",
  flowCompleteTotp: "auth.flow.complete:totp",
  flowCompleteBackupCode: "auth.flow.complete:backup_code",
  flowCompletePasskey: "auth.flow.complete:passkey"
} as const;

export type AuthActionName = (typeof authActionNames)[keyof typeof authActionNames];

export interface AuthActionOptions {
  policies?: PolicySet;
  acl?: ActionAclMode;
  checks?: ActionCheck[];
  hooks?: ActionHooks;
}

const AUTH_ACTION_DEFAULTS: Record<AuthActionName, Pick<ActionDefinition, "consumeFlowOnSuccess" | "security">> = {
  [authActionNames.register]: { consumeFlowOnSuccess: true },
  [authActionNames.loginPassword]: { consumeFlowOnSuccess: true },
  [authActionNames.loginPasskey]: {},
  [authActionNames.sessionRevoke]: {},
  [authActionNames.flowComplete]: { security: false },
  [authActionNames.flowCompleteCaptcha]: { security: false },
  [authActionNames.flowCompleteTotp]: { security: false },
  [authActionNames.flowCompleteBackupCode]: { security: false },
  [authActionNames.flowCompletePasskey]: { security: false }
};

function createAuthActionDefinitions(options: Partial<Record<AuthActionName, AuthActionOptions>> = {}): ActionDefinition[] {
  return Object.entries(AUTH_ACTION_DEFAULTS).map(([name, defaults]) => {
    const overrides = options[name as AuthActionName];
    return {
      name,
      ...defaults,
      policies: overrides?.policies,
      acl: overrides?.acl,
      checks: overrides?.checks,
      hooks: overrides?.hooks
    };
  });
}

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
    governance: {
      resources: authGovernanceResources
    },
    actions: createAuthActionDefinitions(options.actions),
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
      runtime.services.sessionIssuer = services.sessionIssuer;
      runtime.services.authMethods = services.methods;
      runtime.services.security = services.security;
      runtime.services.events = services.events;
      runtime.http.authGuard = requireAuth(services.auth);
      runtime.http.subjectResolver = (req) => {
        if (!req.user?.id) {
          throw new Error("Authenticated request is missing a user");
        }
        return {
          subject: { type: "user", id: req.user.id },
          actor: { type: "user", id: req.user.id },
          actorId: req.user.id,
          sessionId: req.session?.id,
          subjectKey: `user:${req.user.id}`,
          metadata: { userId: req.user.id }
        };
      };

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
  const clock = new SystemClock();
  const tokenService = new NodeTokenService();
  const passwordHasher = new Argon2PasswordHasher();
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
    tokenService,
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
      ],
      {
        challengeMode: options.security?.challengeMode
      }
    );
  const passwordPolicy =
    options.passwordPolicy && "validate" in options.passwordPolicy
      ? options.passwordPolicy
      : new SimplePasswordPolicy(options.passwordPolicy);
  const sessionIssuer = new DefaultSessionIssuer(
    repositories.users,
    repositories.sessions,
    tokenService,
    eventBus,
    clock,
    { ttlMs: options.session?.ttlMs }
  );
  const methods = new AuthMethodRegistry(options.methods);
  methods.register(new PasskeyLoginProvider(
    passkeys,
    repositories.passkeys,
    repositories.authFlows,
    sessionIssuer,
    runtime.actions,
    options.security?.challengeTtlMs
  ));
  const auth = new AuthenticationService(
    repositories.users,
    repositories.credentials,
    repositories.sessions,
    passwordHasher,
    tokenService,
    eventBus,
    clock,
    security,
    passwordPolicy,
    runtime.actions,
    sessionIssuer,
    methods
  );

  return { auth, totp, backupCodes, passkeys, sessionIssuer, methods, security, events: eventBus };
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
