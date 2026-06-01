import type { EntityId, NewUser, User, UserPatch } from "../types/index.js";

export interface UserRepository {
  create(input: NewUser): Promise<User>;
  findById(id: EntityId): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  findByUsername(username: string): Promise<User | null>;
  update(id: EntityId, patch: UserPatch): Promise<User>;
}
