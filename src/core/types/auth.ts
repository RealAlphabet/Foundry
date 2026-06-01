import type { Session } from "./session.js";
import type { User } from "./user.js";

export interface AuthenticatedPrincipal {
  user: User;
  session: Session;
}
