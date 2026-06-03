import type { DataStore } from "foundry-data";
import { NotFoundError } from "foundation-core";
import type { EntityId, NewUser, User, UserPatch, UserRepository } from "../../../core/index.js";
import { authUserEntity } from "../../../entities.js";
import { mapUserRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataUserRepository implements UserRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: NewUser): Promise<User> {
    const timestamp = now();
    const record = await this.data.repo(authUserEntity).create({
      email: input.email.toLowerCase(),
      username: input.username,
      displayName: input.displayName,
      avatarUrl: input.avatarUrl ?? null,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    return mapUserRecord(record);
  }

  async findById(id: EntityId): Promise<User | null> {
    const record = await this.data.repo(authUserEntity).findById(id);
    return record ? mapUserRecord(record) : null;
  }

  async findByEmail(email: string): Promise<User | null> {
    const rows = await this.data.repo(authUserEntity).list({
      where: { email: email.toLowerCase() },
      limit: 1
    });
    return rows[0] ? mapUserRecord(rows[0]) : null;
  }

  async findByUsername(username: string): Promise<User | null> {
    const rows = await this.data.repo(authUserEntity).list({
      where: { username },
      limit: 1
    });
    return rows[0] ? mapUserRecord(rows[0]) : null;
  }

  async update(id: EntityId, patch: UserPatch): Promise<User> {
    const current = await this.findById(id);
    if (!current) throw new NotFoundError("User not found");
    const record = await this.data.repo(authUserEntity).update(id, {
      email: (patch.email ?? current.email).toLowerCase(),
      username: patch.username ?? current.username,
      displayName: patch.displayName ?? current.displayName,
      avatarUrl: patch.avatarUrl === undefined ? current.avatarUrl ?? null : patch.avatarUrl,
      updatedAt: now()
    });
    return mapUserRecord(record);
  }
}

