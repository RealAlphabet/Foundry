import type { DataStore } from "foundry-data";
import type { BusinessReadModelRepository } from "../../../core/repositories.js";
import type { Balance, BusinessDiagnosticsSnapshot, Entitlement, SubjectReference, Subscription } from "../../../core/types.js";
import {
  businessCouponRedemptionEntity,
  businessEntitlementEntity,
  businessLedgerTransactionEntity,
  businessOutboxEntity,
  businessPurchaseEntity,
  businessQuoteEntity,
  businessSubscriptionEntity
} from "../entities.js";
import { mapEntitlementRecord, mapSubscriptionRecord } from "../mappers.js";
import { now } from "../repository-utils.js";
import { DataLedgerRepository } from "./ledger.js";
import { DataBusinessOutboxRepository } from "./reliability.js";

export class DataBusinessReadModelRepository implements BusinessReadModelRepository {
  constructor(private readonly data: DataStore) {}

  async balancesByOwner(owner: SubjectReference): Promise<Balance[]> {
    return new DataLedgerRepository(this.data).listBalancesByOwner(owner);
  }

  async activeEntitlements(subject: SubjectReference): Promise<Entitlement[]> {
    const records = await this.data.repo(businessEntitlementEntity).list({
      where: {
        subject,
        revokedAt: { isNull: true },
        $or: [{ expiresAt: { isNull: true } }, { expiresAt: { gt: now() } }]
      },
      orderBy: [{ field: "createdAt", direction: "desc" }]
    });
    return records.map(mapEntitlementRecord);
  }

  async activeSubscriptions(subject: SubjectReference): Promise<Subscription[]> {
    const records = await this.data.repo(businessSubscriptionEntity).list({
      where: {
        subject,
        status: "active",
        $or: [{ expiresAt: { isNull: true } }, { expiresAt: { gt: now() } }]
      },
      orderBy: [{ field: "startsAt", direction: "desc" }]
    });
    return records.map(mapSubscriptionRecord);
  }

  async couponStats(couponId: string): Promise<{ couponId: string; redemptions: number }> {
    return {
      couponId,
      redemptions: await this.data.repo(businessCouponRedemptionEntity).count({ couponId })
    };
  }

  async diagnostics(): Promise<BusinessDiagnosticsSnapshot> {
    const denials = await this.data.repo(businessOutboxEntity).list({
      where: { type: "business.policy.denied" },
      limit: 500
    });
    const policyDenialsByAction: Record<string, number> = {};
    for (const denial of denials) {
      const action = typeof denial.payloadJson.action === "string" ? denial.payloadJson.action : "unknown";
      policyDenialsByAction[action] = (policyDenialsByAction[action] ?? 0) + 1;
    }

    return {
      outboxPending: await new DataBusinessOutboxRepository(this.data).countPending(),
      recentLedgerTransactions: await this.data.repo(businessLedgerTransactionEntity).count(),
      openQuotes: await this.data.repo(businessQuoteEntity).count({ status: "open" }),
      expiredOpenQuotes: await this.data.repo(businessQuoteEntity).count({ status: "open", expiresAt: { lte: now() } }),
      paymentRequiredPurchases: await this.data.repo(businessPurchaseEntity).count({ status: "payment_required" }),
      policyDenialsByAction
    };
  }
}

