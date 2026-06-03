import type { DataStore } from "foundry-data";
import type { CouponRepository, GiftCardRepository } from "../../../core/repositories.js";
import type { Coupon, CouponRedemption, GiftCard, SubjectReference } from "../../../core/types.js";
import {
  businessCouponEntity,
  businessCouponRedemptionEntity,
  businessGiftCardEntity
} from "../entities.js";
import { mapCouponRecord, mapGiftCardRecord } from "../mappers.js";
import { now } from "../repository-utils.js";

export class DataCouponRepository implements CouponRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon> {
    const record = await this.data.repo(businessCouponEntity).create({
      code: input.code,
      effectsJson: input.effects,
      maxRedemptions: input.maxRedemptions ?? null,
      redeemedCount: 0,
      expiresAt: input.expiresAt ?? null,
      policiesJson: input.policies ?? null,
      createdAt: now(),
      disabledAt: input.disabledAt ?? null
    });
    return mapCouponRecord(record);
  }

  async findByCode(code: string): Promise<Coupon | null> {
    const rows = await this.data.repo(businessCouponEntity).list({
      where: { code },
      limit: 1
    });
    return rows[0] ? mapCouponRecord(rows[0]) : null;
  }

  async countRedemptions(input: { couponId: string; subject?: SubjectReference }): Promise<number> {
    return this.data.repo(businessCouponRedemptionEntity).count(
      input.subject ? { couponId: input.couponId, subject: input.subject } : { couponId: input.couponId }
    );
  }

  async incrementRedemption(id: string): Promise<Coupon> {
    const current = await this.data.repo(businessCouponEntity).findById(id);
    if (!current) throw new Error("coupon_not_found");
    const record = await this.data.repo(businessCouponEntity).update(id, {
      redeemedCount: current.redeemedCount + 1
    });
    return mapCouponRecord(record);
  }

  async recordRedemption(couponId: string, subject: SubjectReference): Promise<CouponRedemption> {
    return this.data.repo(businessCouponRedemptionEntity).create({
      couponId,
      subject,
      createdAt: now()
    });
  }
}

export class DataGiftCardRepository implements GiftCardRepository {
  constructor(private readonly data: DataStore) {}

  async create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard> {
    const record = await this.data.repo(businessGiftCardEntity).create({
      code: input.code,
      couponId: input.couponId,
      prepaidValue: input.prepaidValue ?? null,
      policiesJson: input.policies ?? null,
      createdAt: now(),
      redeemedAt: null
    });
    return mapGiftCardRecord(record);
  }

  async findByCode(code: string): Promise<GiftCard | null> {
    const rows = await this.data.repo(businessGiftCardEntity).list({
      where: { code },
      limit: 1
    });
    return rows[0] ? mapGiftCardRecord(rows[0]) : null;
  }

  async markRedeemed(id: string, redeemedAt = now()): Promise<GiftCard> {
    const record = await this.data.repo(businessGiftCardEntity).update(id, { redeemedAt });
    return mapGiftCardRecord(record);
  }
}

