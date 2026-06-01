import type { EntityId, ISODateString } from "./common.js";

export interface User {
  id: EntityId;
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface NewUser {
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
}

export interface UserPatch {
  email?: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string | null;
}
