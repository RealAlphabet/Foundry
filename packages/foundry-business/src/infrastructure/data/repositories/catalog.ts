import type { DataStore } from "foundry-data";
import type { CurrencyRepository, PlanRepository, PriceRepository, ProductRepository } from "../../../core/repositories.js";
import type { Currency, Plan, Price, Product } from "../../../core/types.js";
import {
  businessCurrencyEntity,
  businessPlanEntity,
  businessPriceEntity,
  businessProductEntity
} from "../entities.js";
import { mapPlanRecord, mapProductRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataCurrencyRepository implements CurrencyRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Currency, "id" | "createdAt">): Promise<Currency> {
    return this.data.repo(businessCurrencyEntity).create({
      ...input,
      createdAt: now()
    });
  }

  async findById(id: string): Promise<Currency | null> {
    return this.data.repo(businessCurrencyEntity).findById(id);
  }

  async findByCode(code: string): Promise<Currency | null> {
    const rows = await this.data.repo(businessCurrencyEntity).list({
      where: { code },
      limit: 1
    });
    return rows[0] ?? null;
  }

  async list(): Promise<Currency[]> {
    return this.data.repo(businessCurrencyEntity).list({
      orderBy: [{ field: "code", direction: "asc" }]
    });
  }
}

export class DataProductRepository implements ProductRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Product, "id" | "createdAt">): Promise<Product> {
    const record = await this.data.repo(businessProductEntity).create({
      key: input.key,
      displayName: input.displayName,
      grantsJson: input.grants,
      acquisitionOptionsJson: input.acquisitionOptions ?? null,
      policiesJson: input.policies ?? null,
      createdAt: now()
    });
    return mapProductRecord(record);
  }

  async findById(id: string): Promise<Product | null> {
    const record = await this.data.repo(businessProductEntity).findById(id);
    return record ? mapProductRecord(record) : null;
  }

  async list(): Promise<Product[]> {
    const records = await this.data.repo(businessProductEntity).list({
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapProductRecord);
  }
}

export class DataPriceRepository implements PriceRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Price, "id" | "createdAt">): Promise<Price> {
    return this.data.repo(businessPriceEntity).create({
      ...input,
      createdAt: now()
    });
  }

  async findById(id: string): Promise<Price | null> {
    return this.data.repo(businessPriceEntity).findById(id);
  }

  async findByKey(key: string): Promise<Price | null> {
    const rows = await this.data.repo(businessPriceEntity).list({
      where: { key },
      limit: 1
    });
    return rows[0] ?? null;
  }

  async list(): Promise<Price[]> {
    return this.data.repo(businessPriceEntity).list({
      orderBy: [{ field: "key", direction: "asc" }]
    });
  }
}

export class DataPlanRepository implements PlanRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Plan, "id" | "createdAt">): Promise<Plan> {
    const record = await this.data.repo(businessPlanEntity).create({
      key: input.key,
      groupKey: input.groupKey ?? null,
      displayName: input.displayName,
      priceCurrencyId: input.priceCurrencyId ?? null,
      priceAmount: input.priceAmount ?? null,
      durationDays: input.durationDays ?? null,
      grantsJson: input.grants,
      policiesJson: input.policies ?? null,
      createdAt: now()
    });
    return mapPlanRecord(record);
  }

  async findById(id: string): Promise<Plan | null> {
    const record = await this.data.repo(businessPlanEntity).findById(id);
    return record ? mapPlanRecord(record) : null;
  }

  async list(): Promise<Plan[]> {
    const records = await this.data.repo(businessPlanEntity).list({
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapPlanRecord);
  }
}

