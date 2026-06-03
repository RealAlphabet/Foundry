import type { DataStore } from "foundry-data";
import type { EntitlementRepository, InventoryRepository } from "../../../core/repositories.js";
import type { Entitlement, InventoryItemDefinition, InventoryItemInstance } from "../../../core/types.js";
import {
  businessEntitlementEntity,
  businessInventoryDefinitionEntity,
  businessInventoryInstanceEntity
} from "../entities.js";
import {
  mapEntitlementRecord,
  mapInventoryDefinitionRecord,
  mapInventoryInstanceRecord
} from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataInventoryRepository implements InventoryRepository {
  constructor(private readonly data: DataStore) {}

  async createDefinition(
    input: Omit<InventoryItemDefinition, "id" | "createdAt">
  ): Promise<InventoryItemDefinition> {
    const record = await this.data.repo(businessInventoryDefinitionEntity).create({
      key: input.key,
      displayName: input.displayName,
      stackable: input.stackable,
      metadataJson: input.metadata,
      createdAt: now()
    });
    return mapInventoryDefinitionRecord(record);
  }

  async findDefinitionById(id: string): Promise<InventoryItemDefinition | null> {
    const record = await this.data.repo(businessInventoryDefinitionEntity).findById(id);
    return record ? mapInventoryDefinitionRecord(record) : null;
  }

  async grant(input: Omit<InventoryItemInstance, "id" | "createdAt">): Promise<InventoryItemInstance> {
    const record = await this.data.repo(businessInventoryInstanceEntity).create({
      definitionId: input.definitionId,
      owner: input.owner,
      quantity: input.quantity,
      metadataJson: input.metadata,
      createdAt: now(),
      revokedAt: input.revokedAt ?? null
    });
    return mapInventoryInstanceRecord(record);
  }

  async listByOwner(owner: InventoryItemInstance["owner"]): Promise<InventoryItemInstance[]> {
    const records = await this.data.repo(businessInventoryInstanceEntity).list({
      where: { owner, revokedAt: { isNull: true } }
    });
    return records.map(mapInventoryInstanceRecord);
  }
}

export class DataEntitlementRepository implements EntitlementRepository {
  constructor(private readonly data: DataStore) {}

  async grant(input: Omit<Entitlement, "id" | "createdAt">): Promise<Entitlement> {
    const record = await this.data.repo(businessEntitlementEntity).create({
      key: input.key,
      subject: input.subject,
      expiresAt: input.expiresAt ?? null,
      createdAt: now(),
      revokedAt: input.revokedAt ?? null
    });
    return mapEntitlementRecord(record);
  }

  async listBySubject(subject: Entitlement["subject"]): Promise<Entitlement[]> {
    const records = await this.data.repo(businessEntitlementEntity).list({
      where: { subject, revokedAt: { isNull: true } },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapEntitlementRecord);
  }

  async revoke(id: string, revokedAt = now()): Promise<void> {
    await this.data.repo(businessEntitlementEntity).update(id, { revokedAt });
  }
}

