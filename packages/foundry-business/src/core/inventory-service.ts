import { BusinessError } from "./errors.js";
import type { BusinessId, InventoryItemDefinition, InventoryItemInstance, SubjectReference } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";
import type { BusinessEventPublisher } from "./outbox-services.js";

export class InventoryService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: BusinessEventPublisher) {}

  async createDefinition(input: Omit<InventoryItemDefinition, "id" | "createdAt">): Promise<InventoryItemDefinition> {
    return this.repos.inventory.createDefinition(input);
  }

  async grant(owner: SubjectReference, definitionId: BusinessId, quantity = 1, metadata: Record<string, unknown> = {}): Promise<InventoryItemInstance> {
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new BusinessError("Inventory quantity must be a positive integer", "invalid_inventory_quantity");
    }
    const item = await this.repos.inventory.grant({
      owner,
      definitionId,
      quantity,
      metadata,
      revokedAt: undefined
    });
    await this.events.emit("inventory.item.granted", { itemId: item.id, definitionId, owner }, owner);
    return item;
  }

  list(owner: SubjectReference): Promise<InventoryItemInstance[]> {
    return this.repos.inventory.listByOwner(owner);
  }
}
