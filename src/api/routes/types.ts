import type { EventRepository } from "../../core/repositories/index.js";
import type {
  AuthenticationService,
  OAuthService,
  TotpService
} from "../../core/services/index.js";

export interface ApiDependencies {
  auth: AuthenticationService;
  oauth: OAuthService;
  totp: TotpService;
  events: EventRepository;
}
