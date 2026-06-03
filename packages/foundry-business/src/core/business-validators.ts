import { assertMinorUnitAmount } from "./amounts.js";
import { BusinessError } from "./errors.js";
import type {
  AcquisitionOption,
  AmountPolicy,
  Coupon,
  Grant,
  SubjectReference
} from "./types.js";

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export function assertSameSubject(expected: SubjectReference, actual: SubjectReference): void {
  if (expected.type !== actual.type || expected.id !== actual.id) {
    throw new BusinessError("Subscription does not belong to subject", "subscription_subject_mismatch");
  }
}

export function validateGrants(grants: Grant[], amountPolicy: AmountPolicy): void {
  for (const grant of grants) {
    if (grant.type === "currency") {
      assertMinorUnitAmount(grant.amount, amountPolicy);
    }
    if (grant.type === "inventory" && grant.quantity !== undefined && (!Number.isInteger(grant.quantity) || grant.quantity < 1)) {
      throw new BusinessError("Inventory grant quantity must be a positive integer", "invalid_inventory_grant_quantity");
    }
    if (grant.type === "duration" && (!Number.isInteger(grant.durationDays) || grant.durationDays < 1)) {
      throw new BusinessError("Duration grant must be a positive integer number of days", "invalid_duration_grant");
    }
  }
}

export function validateAcquisitionOptions(options: AcquisitionOption[] | undefined, amountPolicy: AmountPolicy): void {
  if (!options) return;
  const keys = new Set<string>();
  for (const option of options) {
    if (!option.key) {
      throw new BusinessError("Acquisition option key is required", "invalid_acquisition_option");
    }
    if (keys.has(option.key)) {
      throw new BusinessError("Acquisition option keys must be unique", "duplicate_acquisition_option");
    }
    keys.add(option.key);
    validateAcquisitionOption(option, amountPolicy);
  }
}

export function validateCouponEffect(effect: Coupon["effects"][number], amountPolicy: AmountPolicy): void {
  if (effect.type === "grant") validateGrants(effect.grants, amountPolicy);
  if (effect.type === "discount") {
    if (effect.amountOff) assertMinorUnitAmount(effect.amountOff, amountPolicy);
    if (effect.percentOff !== undefined && (effect.percentOff <= 0 || effect.percentOff > 100)) {
      throw new BusinessError("Discount percent must be between 0 and 100", "invalid_discount_percent");
    }
  }
  if (effect.type === "duration" && (!Number.isInteger(effect.durationDays) || effect.durationDays < 1)) {
    throw new BusinessError("Duration effect must be a positive integer number of days", "invalid_duration_effect");
  }
}

export function validateAcquisitionOption(option: AcquisitionOption, amountPolicy: AmountPolicy): void {
  if (!Array.isArray(option.requirements) || option.requirements.length === 0) {
    throw new BusinessError("Acquisition option requires at least one requirement", "invalid_acquisition_option");
  }
  for (const requirement of option.requirements) {
    if (requirement.type === "wallet.currency") {
      assertPositiveMinorUnitAmount(requirement.amount, amountPolicy);
    } else if (requirement.type === "payment.price") {
      if (!requirement.priceRef) {
        throw new BusinessError("Payment price requirement requires a priceRef", "invalid_acquisition_requirement");
      }
    } else {
      throw new BusinessError("Unsupported acquisition requirement", "unsupported_acquisition_requirement");
    }
  }
}

function assertPositiveMinorUnitAmount(amount: string, amountPolicy: AmountPolicy): void {
  assertMinorUnitAmount(amount, amountPolicy);
  if (BigInt(amount) <= 0n) {
    throw new BusinessError("Acquisition amount must be positive", "invalid_acquisition_amount");
  }
}
