import type { DataStore } from "foundry-data";
import type { ActionTransactionManager, EventRepository } from "foundation-core";
import type {
  BackupCodeRepository,
  PasskeyRepository,
  PasswordCredentialRepository,
  SessionRepository,
  TotpSecretRepository,
  UserRepository
} from "../../core/index.js";
import type { AuthFlowManager, RateLimitStore } from "../../security/index.js";
import { DataBackupCodeRepository } from "./repositories/backup-codes.js";
import { DataPasswordCredentialRepository } from "./repositories/credentials.js";
import { DataEventRepository } from "./repositories/events.js";
import { DataAuthFlowManager } from "./repositories/flows.js";
import { DataPasskeyRepository } from "./repositories/passkeys.js";
import { DataRateLimitStore } from "./repositories/rate-limits.js";
import { DataSessionRepository } from "./repositories/sessions.js";
import { DataTotpSecretRepository } from "./repositories/totp.js";
import { DataActionTransactionManager } from "./repositories/transactions.js";
import { DataUserRepository } from "./repositories/users.js";

export interface DataAuthRepositories {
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

export function createDataAuthRepositories(data: DataStore): DataAuthRepositories {
  return {
    users: new DataUserRepository(data),
    credentials: new DataPasswordCredentialRepository(data),
    sessions: new DataSessionRepository(data),
    events: new DataEventRepository(data),
    totpSecrets: new DataTotpSecretRepository(data),
    authFlows: new DataAuthFlowManager(data),
    rateLimits: new DataRateLimitStore(data),
    backupCodes: new DataBackupCodeRepository(data),
    passkeys: new DataPasskeyRepository(data),
    actionTransactions: new DataActionTransactionManager(data)
  };
}

export * from "./repositories/backup-codes.js";
export * from "./repositories/credentials.js";
export * from "./repositories/events.js";
export * from "./repositories/flows.js";
export * from "./repositories/passkeys.js";
export * from "./repositories/rate-limits.js";
export * from "./repositories/sessions.js";
export * from "./repositories/totp.js";
export * from "./repositories/transactions.js";
export * from "./repositories/users.js";
