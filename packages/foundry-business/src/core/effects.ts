import type { BusinessRepositories } from "./repositories.js";
import type { CouponEffect, SubjectReference } from "./types.js";
import type { WalletResolutionContext } from "./wallet-resolution.js";

export interface CouponEffectContext {
  subject: SubjectReference;
  referenceType: string;
  referenceId: string;
  repositories: BusinessRepositories;
  walletResolution?: WalletResolutionContext;
  subscriptionId?: string;
}

export interface CouponEffectProcessor<TEffect extends CouponEffect = CouponEffect> {
  type: TEffect["type"];
  apply(effect: TEffect, ctx: CouponEffectContext): Promise<void>;
}

export class UnsupportedCouponEffectError extends Error {
  constructor(readonly effectType: string, readonly code = "coupon_effect_not_supported") {
    super(`Coupon effect is not supported: ${effectType}`);
  }
}

export class CouponEffectProcessorRegistry {
  private readonly processors = new Map<string, CouponEffectProcessor>();

  register<TEffect extends CouponEffect>(processor: CouponEffectProcessor<TEffect>): void {
    if (this.processors.has(processor.type)) {
      throw new Error(`Coupon effect processor already registered: ${processor.type}`);
    }
    this.processors.set(processor.type, processor as CouponEffectProcessor);
  }

  async apply(effect: CouponEffect, ctx: CouponEffectContext): Promise<void> {
    const processor = this.processors.get(effect.type);
    if (!processor) {
      throw new UnsupportedCouponEffectError(effect.type);
    }
    await processor.apply(effect, ctx);
  }
}

export function createDefaultCouponEffectProcessors(input: {
  applyGrants: (
    subject: SubjectReference,
    grants: Extract<CouponEffect, { type: "grant" }>["grants"],
    context: { referenceType: string; referenceId: string } & WalletResolutionContext
  ) => Promise<void>;
}): CouponEffectProcessorRegistry {
  const registry = new CouponEffectProcessorRegistry();

  registry.register<Extract<CouponEffect, { type: "grant" }>>({
    type: "grant",
    async apply(effect, ctx) {
      await input.applyGrants(ctx.subject, effect.grants, {
        referenceType: ctx.referenceType,
        referenceId: ctx.referenceId,
        ...ctx.walletResolution
      });
    }
  });

  registry.register<Extract<CouponEffect, { type: "duration" }>>({
    type: "duration",
    async apply(_effect, ctx) {
      if (!ctx.subscriptionId) {
        throw new UnsupportedCouponEffectError("duration", "coupon_duration_requires_subscription_context");
      }
      throw new UnsupportedCouponEffectError("duration", "coupon_duration_processor_not_implemented");
    }
  });

  registry.register<Extract<CouponEffect, { type: "discount" }>>({
    type: "discount",
    async apply() {
      throw new UnsupportedCouponEffectError("discount", "coupon_discount_requires_checkout_module");
    }
  });

  return registry;
}
