import type { DataStore } from "foundry-data";
import type { PurchaseRepository, QuoteRepository } from "../../../core/repositories.js";
import type { CursorPagination, PaginatedResult, Purchase, Quote, QuoteStatus } from "../../../core/types.js";
import { businessPurchaseEntity, businessQuoteEntity } from "../entities.js";
import { mapPurchaseRecord, mapQuoteRecord } from "../mappers.js";
import { normalizeBusinessLimit, now } from "../repository-utils.js";

export class DataQuoteRepository implements QuoteRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Quote, "id" | "createdAt">): Promise<Quote> {
    const record = await this.data.repo(businessQuoteEntity).create({
      subject: input.subject,
      productId: input.productId,
      optionKey: input.optionKey,
      requirementsJson: input.requirements,
      amountsJson: input.amounts,
      status: input.status,
      expiresAt: input.expiresAt,
      createdAt: now()
    });
    return mapQuoteRecord(record);
  }

  async findById(id: string): Promise<Quote | null> {
    const record = await this.data.repo(businessQuoteEntity).findById(id);
    return record ? mapQuoteRecord(record) : null;
  }

  async listBySubject(subject: Quote["subject"], options: CursorPagination = {}): Promise<PaginatedResult<Quote>> {
    const page = await this.data.repo(businessQuoteEntity).paginate({
      where: { subject },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: options.limit,
      cursor: options.cursor
    });
    return {
      items: page.items.map(mapQuoteRecord),
      nextCursor: page.nextCursor ?? undefined
    };
  }

  async listOpenExpired(now: string, limit = 100): Promise<Quote[]> {
    const records = await this.data.repo(businessQuoteEntity).list({
      where: { status: "open", expiresAt: { lte: now } },
      orderBy: [{ field: "expiresAt", direction: "asc" }],
      limit: normalizeBusinessLimit(limit)
    });
    return records.map(mapQuoteRecord);
  }

  async updateStatus(id: string, status: QuoteStatus): Promise<Quote> {
    const record = await this.data.repo(businessQuoteEntity).update(id, { status });
    return mapQuoteRecord(record);
  }
}

export class DataPurchaseRepository implements PurchaseRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Purchase, "id" | "createdAt">): Promise<Purchase> {
    const record = await this.data.repo(businessPurchaseEntity).create({
      subject: input.subject,
      productId: input.productId,
      optionKey: input.optionKey,
      quoteId: input.quoteId ?? null,
      status: input.status,
      createdAt: now(),
      completedAt: input.completedAt ?? null
    });
    return mapPurchaseRecord(record);
  }

  async findById(id: string): Promise<Purchase | null> {
    const record = await this.data.repo(businessPurchaseEntity).findById(id);
    return record ? mapPurchaseRecord(record) : null;
  }

  async findByQuoteId(quoteId: string): Promise<Purchase | null> {
    const rows = await this.data.repo(businessPurchaseEntity).list({
      where: { quoteId },
      limit: 1
    });
    return rows[0] ? mapPurchaseRecord(rows[0]) : null;
  }

  async listBySubject(subject: Purchase["subject"], options: CursorPagination = {}): Promise<PaginatedResult<Purchase>> {
    const page = await this.data.repo(businessPurchaseEntity).paginate({
      where: { subject },
      orderBy: [{ field: "createdAt", direction: "desc" }],
      limit: options.limit,
      cursor: options.cursor
    });
    return {
      items: page.items.map(mapPurchaseRecord),
      nextCursor: page.nextCursor ?? undefined
    };
  }

  async updateStatus(id: string, status: Purchase["status"], completedAt?: string): Promise<Purchase> {
    const record = await this.data.repo(businessPurchaseEntity).update(id, {
      status,
      completedAt: completedAt ?? null
    });
    return mapPurchaseRecord(record);
  }
}

