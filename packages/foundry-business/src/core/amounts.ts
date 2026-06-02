import type { AmountPolicy, Currency } from "./types.js";

export const defaultAmountPolicy: AmountPolicy = {
  maxDigits: 78
};

export class AmountError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export interface FormatAmountOptions {
  minFractionDigits?: number;
  maxFractionDigits?: number;
  trimTrailingZeros?: boolean;
}

export function assertCurrencyDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) {
    throw new AmountError("Currency decimals must be an integer between 0 and 30", "invalid_currency_decimals");
  }
}

export function assertMinorUnitAmount(amount: string, policy: AmountPolicy = defaultAmountPolicy): void {
  if (!/^-?(0|[1-9]\d*)$/.test(amount)) {
    throw new AmountError("Amount must be a canonical integer string", "invalid_minor_amount");
  }

  const digits = amount.startsWith("-") ? amount.slice(1) : amount;
  if (digits.length > policy.maxDigits) {
    throw new AmountError("Amount exceeds maximum digit length", "amount_too_large");
  }
}

export function parseAmount(value: string, currency: Pick<Currency, "decimals">, policy: AmountPolicy = defaultAmountPolicy): string {
  assertCurrencyDecimals(currency.decimals);
  if (!/^(0|[1-9]\d*)(\.\d+)?$/.test(value)) {
    throw new AmountError("Display amount must be a positive decimal string", "invalid_display_amount");
  }

  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > currency.decimals) {
    throw new AmountError("Display amount has too many decimal places", "too_many_decimal_places");
  }

  const minor = `${whole}${fraction.padEnd(currency.decimals, "0")}`.replace(/^0+(?=\d)/, "");
  const canonical = minor === "" ? "0" : minor;
  assertMinorUnitAmount(canonical, policy);
  return canonical;
}

export function formatAmount(amount: string, currency: Pick<Currency, "decimals">, options: FormatAmountOptions = {}): string {
  assertCurrencyDecimals(currency.decimals);
  assertMinorUnitAmount(amount);

  const negative = amount.startsWith("-");
  const digits = negative ? amount.slice(1) : amount;
  const padded = digits.padStart(currency.decimals + 1, "0");
  const whole = currency.decimals === 0 ? padded : padded.slice(0, -currency.decimals);
  let fraction = currency.decimals === 0 ? "" : padded.slice(-currency.decimals);

  const maxFractionDigits = options.maxFractionDigits ?? currency.decimals;
  const minFractionDigits = options.minFractionDigits ?? (options.trimTrailingZeros ? 0 : Math.min(currency.decimals, maxFractionDigits));
  if (maxFractionDigits < currency.decimals) {
    fraction = fraction.slice(0, maxFractionDigits);
  }
  if (options.trimTrailingZeros) {
    fraction = fraction.replace(/0+$/, "");
  }
  if (fraction.length < minFractionDigits) {
    fraction = fraction.padEnd(minFractionDigits, "0");
  }

  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

export function addMinorUnits(left: string, right: string, policy: AmountPolicy = defaultAmountPolicy): string {
  assertMinorUnitAmount(left, policy);
  assertMinorUnitAmount(right, policy);
  const result = (BigInt(left) + BigInt(right)).toString();
  assertMinorUnitAmount(result, policy);
  return result;
}
