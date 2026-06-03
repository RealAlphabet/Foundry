import type { FoundryObservability } from "foundry-observability";
import { assertMinorUnitAmount } from "./amounts.js";
import { BusinessError } from "./errors.js";
import { validateCouponEffect } from "./business-validators.js";
import { assertBusinessPolicies } from "./policy-enforcement.js";
import type { CouponEffectProcessorRegistry } from "./effects.js";
import { UnsupportedCouponEffectError } from "./effects.js";
import type { BusinessPolicyRegistry } from "./policies.js";
import type { BusinessEventPublisher } from "./outbox-services.js";
import type { BusinessRepositories } from "./repositories.js";
import type {
  AmountPolicy,
  Coupon,
  GiftCard,
  SubjectReference
} from "./types.js";
import type { WalletResolutionContext } from "./wallet-resolution.js";

export class CouponService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly effects: CouponEffectProcessorRegistry,
    private readonly events: BusinessEventPublisher,
    private readonly policies: BusinessPolicyRegistry,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async create(input: Omit<Coupon, "id" | "redeemedCount" | "createdAt">): Promise<Coupon> {
    for (const effect of input.effects) validateCouponEffect(effect, this.amountPolicy);
    return this.repos.coupons.create(input);
  }

  async redeem(subject: SubjectReference, code: string, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<Coupon> {
    return this.repos.transactions.run(async () => {
      const operation = async () => {
        const coupon = await this.repos.coupons.findByCode(code);
        if (!coupon || coupon.disabledAt || (coupon.expiresAt && coupon.expiresAt <= new Date().toISOString())) {
          throw new BusinessError("Coupon is not redeemable", "coupon_not_redeemable");
        }
        if (coupon.maxRedemptions !== undefined && coupon.redeemedCount >= coupon.maxRedemptions) {
          throw new BusinessError("Coupon redemption limit reached", "coupon_limit_reached");
        }
        await assertBusinessPolicies({
          action: "coupon.redeem",
          subject,
          target: { type: "coupon", value: coupon },
          repos: this.repos,
          policies: this.policies,
          events: this.events,
          observability: this.observability
        });

        await this.repos.coupons.recordRedemption(coupon.id, subject);
        const updated = await this.repos.coupons.incrementRedemption(coupon.id);
        for (const effect of coupon.effects) {
          const span = this.observability.tracer.startSpan("business.effect.apply", { effectType: effect.type });
          try {
            await this.effects.apply(effect, {
              subject,
              referenceType: "coupon",
              referenceId: coupon.id,
              repositories: this.repos,
              walletResolution: options
            });
            span.end();
          } catch (error) {
            span.end(error);
            if (error instanceof UnsupportedCouponEffectError) {
              throw new BusinessError(error.message, error.code);
            }
            throw error;
          }
        }
        await this.events.emit("coupon.redeemed", { couponId: coupon.id, code }, subject);
        this.observability.metrics.increment("foundry.business.coupon.redeemed", 1);
        return updated;
      };

      if (options.idempotencyKey) {
        return this.runIdempotent("coupon.redeem", options.idempotencyKey, operation);
      }
      return operation();
    });
  }

  private async runIdempotent<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    const existing = await this.repos.idempotency.find(scope, key);
    if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
    if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
    await this.repos.idempotency.create({ scope, key, status: "started" });
    const result = await work();
    await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
    return result;
  }
}

export class GiftCardService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly coupons: CouponService,
    private readonly events: BusinessEventPublisher,
    private readonly policies: BusinessPolicyRegistry,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async create(input: Omit<GiftCard, "id" | "createdAt" | "redeemedAt">): Promise<GiftCard> {
    if (input.prepaidValue) assertMinorUnitAmount(input.prepaidValue, this.amountPolicy);
    return this.repos.giftCards.create(input);
  }

  async redeem(subject: SubjectReference, code: string, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<GiftCard> {
    return this.repos.transactions.run(async () => {
      const giftCard = await this.repos.giftCards.findByCode(code);
      if (!giftCard || giftCard.redeemedAt) throw new BusinessError("Gift card is not redeemable", "gift_card_not_redeemable");
      await assertBusinessPolicies({
        action: "gift_card.redeem",
        subject,
        target: { type: "gift_card", value: giftCard },
        repos: this.repos,
        policies: this.policies,
        events: this.events,
        observability: this.observability
      });
      await this.coupons.redeem(subject, code, options);
      const redeemed = await this.repos.giftCards.markRedeemed(giftCard.id);
      await this.events.emit("gift_card.redeemed", { giftCardId: giftCard.id }, subject);
      return redeemed;
    });
  }
}
