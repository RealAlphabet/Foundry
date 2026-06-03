import type { DataStore } from "foundry-data";
import type { SubscriptionRepository } from "../../../core/repositories.js";
import type { CursorPagination, PaginatedResult, Subscription } from "../../../core/types.js";
import { businessSubscriptionEntity } from "../entities.js";
import { mapSubscriptionRecord } from "../mappers.js";
import { normalizeBusinessLimit } from "../repository-utils.js";

export class DataSubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Subscription, "id">): Promise<Subscription> {
    const record = await this.data.repo(businessSubscriptionEntity).create({
      subject: input.subject,
      planId: input.planId,
      status: input.status,
      startsAt: input.startsAt,
      expiresAt: input.expiresAt ?? null,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd,
      cancelledAt: input.cancelledAt ?? null
    });
    return mapSubscriptionRecord(record);
  }

  async findById(id: string): Promise<Subscription | null> {
    const record = await this.data.repo(businessSubscriptionEntity).findById(id);
    return record ? mapSubscriptionRecord(record) : null;
  }

  async listBySubject(subject: Subscription["subject"], options: CursorPagination = {}): Promise<PaginatedResult<Subscription>> {
    const page = await this.data.repo(businessSubscriptionEntity).paginate({
      where: { subject },
      orderBy: [{ field: "startsAt", direction: "desc" }],
      limit: options.limit,
      cursor: options.cursor
    });
    return {
      items: page.items.map(mapSubscriptionRecord),
      nextCursor: page.nextCursor ?? undefined
    };
  }

  async listActiveBySubject(subject: Subscription["subject"]): Promise<Subscription[]> {
    const records = await this.data.repo(businessSubscriptionEntity).list({
      where: { subject, status: "active" },
      orderBy: [{ field: "startsAt", direction: "desc" }]
    });
    return records.map(mapSubscriptionRecord);
  }

  async listActiveExpired(now: string, limit = 100): Promise<Subscription[]> {
    const records = await this.data.repo(businessSubscriptionEntity).list({
      where: { status: "active", expiresAt: { isNull: false, lte: now } },
      orderBy: [{ field: "expiresAt", direction: "asc" }],
      limit: normalizeBusinessLimit(limit)
    });
    return records.map(mapSubscriptionRecord);
  }

  async update(input: {
    id: string;
    status?: Subscription["status"];
    startsAt?: string;
    expiresAt?: string | null;
    cancelAtPeriodEnd?: boolean;
    cancelledAt?: string | null;
  }): Promise<Subscription> {
    const current = await this.findById(input.id);
    if (!current) throw new Error("subscription_not_found");
    const record = await this.data.repo(businessSubscriptionEntity).update(input.id, {
      status: input.status ?? current.status,
      startsAt: input.startsAt ?? current.startsAt,
      expiresAt: input.expiresAt === undefined ? current.expiresAt ?? null : input.expiresAt,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? current.cancelAtPeriodEnd,
      cancelledAt: input.cancelledAt === undefined ? current.cancelledAt ?? null : input.cancelledAt
    });
    return mapSubscriptionRecord(record);
  }
}

