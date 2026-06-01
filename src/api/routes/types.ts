import type { EventRepository } from "../../core/repositories/index.js";
import type {
  AuthenticationService,
  BackupCodeService,
  OAuthService,
  PasskeyService,
  TotpService
} from "../../core/services/index.js";

export interface ApiDependencies {
  auth: AuthenticationService;
  oauth: OAuthService;
  totp: TotpService;
  backupCodes: BackupCodeService;
  passkeys: PasskeyService;
  events: EventRepository;
}
