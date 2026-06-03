import type { EntityId, ISODateString } from "./common.js";

export interface TotpSecret {
  userId: EntityId;
  secretEncrypted: string;
  enabledAt: ISODateString;
}
