import type { EntityId, ISODateString } from "./common.js";

export interface Passkey {
  id: EntityId;
  userId: EntityId;
  credentialId: string;
  name: string;
  publicKey: string;
  counter: number;
  transports: string[];
  createdAt: ISODateString;
  lastUsedAt?: ISODateString;
}

export interface PublicPasskey {
  id: EntityId;
  name: string;
  createdAt: ISODateString;
  lastUsedAt?: ISODateString;
}

export function toPublicPasskey(passkey: Passkey): PublicPasskey {
  return {
    id: passkey.id,
    name: passkey.name,
    createdAt: passkey.createdAt,
    lastUsedAt: passkey.lastUsedAt
  };
}
