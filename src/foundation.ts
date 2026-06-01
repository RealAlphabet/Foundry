import { createApp } from "./api/app.js";
import {
  AuthenticationService,
  OAuthProviderRegistry,
  OAuthService,
  PersistentEventBus,
  SystemClock,
  TotpService,
  NotificationService,
  SecurityPolicyRegistry,
  SecurityService,
  SimplePasswordPolicy,
  type AuthFlowManager,
  type CaptchaProvider,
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
  SQLiteEventRepository,
  SQLiteNotificationRepository,
  SQLiteOAuthConnectionRepository,
  SQLitePasswordCredentialRepository,
  SQLiteSessionRepository,
  SQLiteTotpSecretRepository,
  SQLiteUserRepository
} from "./infrastructure/sqlite/index.js";

export interface FoundationCoreOptions {
  databasePath: string;
  encryptionKey: Buffer;
  security?: {
    policies?: SecurityPolicyMap;
    registry?: SecurityPolicyRegistry;
    service?: SecurityService;
    flowManager?: AuthFlowManager;
    captchaProviders?: CaptchaProvider[];
    challengeTtlMs?: number;
  };
  passwordPolicy?: PasswordPolicy | SimplePasswordPolicyOptions;
  oauth?: {
    google?: OAuthClientConfig;
    discord?: OAuthClientConfig;
  };
}

export function createFoundationCore(options: FoundationCoreOptions) {
  const sqlite = new SQLiteConnection({ path: options.databasePath });
  const users = new SQLiteUserRepository(sqlite.db);
  const credentials = new SQLitePasswordCredentialRepository(sqlite.db);
  const sessions = new SQLiteSessionRepository(sqlite.db);
  const events = new SQLiteEventRepository(sqlite.db);
  const oauthConnections = new SQLiteOAuthConnectionRepository(sqlite.db);
  const totpSecrets = new SQLiteTotpSecretRepository(sqlite.db);
  const notifications = new SQLiteNotificationRepository(sqlite.db);

  const eventBus = new PersistentEventBus(events);
  const cipher = new AesGcmSecretCipher(options.encryptionKey);
  const security =
    options.security?.service ??
    new SecurityService(
      options.security?.registry ?? new SecurityPolicyRegistry(options.security?.policies),
      new SystemClock(),
      options.security?.challengeTtlMs,
      options.security?.flowManager,
      options.security?.captchaProviders
    );
  const passwordPolicy =
    options.passwordPolicy && "validate" in options.passwordPolicy
      ? options.passwordPolicy
      : new SimplePasswordPolicy(options.passwordPolicy);
  const auth = new AuthenticationService(
    users,
    credentials,
    sessions,
    new Argon2PasswordHasher(),
    new NodeTokenService(),
    eventBus,
    new SystemClock(),
    security,
    passwordPolicy
  );

  const registry = new OAuthProviderRegistry();
  if (options.oauth?.google) {
    registry.register(new GoogleOAuthStrategy(options.oauth.google));
  }
  if (options.oauth?.discord) {
    registry.register(new DiscordOAuthStrategy(options.oauth.discord));
  }

  const oauth = new OAuthService(registry, oauthConnections, cipher, eventBus);
  const totp = new TotpService(totpSecrets, new OtplibTotpProvider(), cipher, eventBus);
  const notificationService = new NotificationService(notifications);
  const app = createApp({ auth, oauth, totp, events });

  return {
    app,
    close: () => sqlite.close(),
    repositories: {
      users,
      credentials,
      sessions,
      events,
      oauthConnections,
      totpSecrets,
      notifications
    },
    services: {
      auth,
      oauth,
      totp,
      notifications: notificationService,
      events: eventBus,
      security
    }
  };
}
