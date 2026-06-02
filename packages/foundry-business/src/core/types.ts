export type BusinessId = string;
export type ISODateString = string;

export interface SubjectReference {
  type: string;
  id: string;
}

export interface AmountPolicy {
  maxDigits: number;
}

export interface Currency {
  id: BusinessId;
  code: string;
  displayName: string;
  decimals: number;
  transferable: boolean;
  createdAt: ISODateString;
}

export interface Wallet {
  id: BusinessId;
  owner: SubjectReference;
  createdAt: ISODateString;
}

export interface Balance {
  walletId: BusinessId;
  currencyId: BusinessId;
  amount: string;
}

export interface LedgerTransaction {
  id: BusinessId;
  reason: string;
  idempotencyKey?: string;
  referenceType?: string;
  referenceId?: string;
  createdAt: ISODateString;
}

export interface LedgerEntry {
  id: BusinessId;
  transactionId: BusinessId;
  walletId: BusinessId;
  currencyId: BusinessId;
  amount: string;
  createdAt: ISODateString;
}

export interface InventoryItemDefinition {
  id: BusinessId;
  key: string;
  displayName: string;
  stackable: boolean;
  metadata: Record<string, unknown>;
  createdAt: ISODateString;
}

export interface InventoryItemInstance {
  id: BusinessId;
  definitionId: BusinessId;
  owner: SubjectReference;
  quantity: number;
  metadata: Record<string, unknown>;
  createdAt: ISODateString;
  revokedAt?: ISODateString;
}

export interface Entitlement {
  id: BusinessId;
  key: string;
  subject: SubjectReference;
  expiresAt?: ISODateString;
  createdAt: ISODateString;
  revokedAt?: ISODateString;
}

export type Grant =
  | { type: "currency"; currencyId: BusinessId; amount: string; walletId?: BusinessId }
  | { type: "inventory"; definitionId: BusinessId; quantity?: number; metadata?: Record<string, unknown> }
  | { type: "entitlement"; key: string; expiresAt?: ISODateString; durationDays?: number }
  | { type: "duration"; durationDays: number };

export type BusinessPolicySetMode = "all" | "any";
export type BusinessPolicyRefMode = "required" | "advisory";

export interface BusinessPolicyRef<TConfig = unknown> {
  name: string;
  config?: TConfig;
  mode?: BusinessPolicyRefMode;
}

export interface BusinessPolicySet {
  mode?: BusinessPolicySetMode;
  refs: BusinessPolicyRef[];
}

export interface Product {
  id: BusinessId;
  key: string;
  displayName: string;
  grants: Grant[];
  policies?: BusinessPolicySet;
  createdAt: ISODateString;
}

export interface Plan {
  id: BusinessId;
  key: string;
  groupKey?: string;
  displayName: string;
  priceCurrencyId?: BusinessId;
  priceAmount?: string;
  durationDays?: number;
  grants: Grant[];
  policies?: BusinessPolicySet;
  createdAt: ISODateString;
}

export type SubscriptionStatus = "active" | "cancelled" | "expired";

export interface Subscription {
  id: BusinessId;
  subject: SubjectReference;
  planId: BusinessId;
  status: SubscriptionStatus;
  startsAt: ISODateString;
  expiresAt?: ISODateString;
  cancelledAt?: ISODateString;
}

export type CouponEffect =
  | { type: "discount"; percentOff?: number; amountOff?: string; currencyId?: BusinessId }
  | { type: "grant"; grants: Grant[] }
  | { type: "duration"; durationDays: number };

export interface Coupon {
  id: BusinessId;
  code: string;
  effects: CouponEffect[];
  maxRedemptions?: number;
  redeemedCount: number;
  expiresAt?: ISODateString;
  policies?: BusinessPolicySet;
  createdAt: ISODateString;
  disabledAt?: ISODateString;
}

export interface CouponRedemption {
  id: BusinessId;
  couponId: BusinessId;
  subject: SubjectReference;
  createdAt: ISODateString;
}

export interface GiftCard {
  id: BusinessId;
  code: string;
  couponId: BusinessId;
  prepaidValue?: string;
  policies?: BusinessPolicySet;
  createdAt: ISODateString;
  redeemedAt?: ISODateString;
}

export interface IdempotencyRecord {
  scope: string;
  key: string;
  status: "started" | "completed";
  responseJson?: string;
  createdAt: ISODateString;
  completedAt?: ISODateString;
}

export interface BusinessOutboxEvent {
  id: BusinessId;
  type: string;
  payload: Record<string, unknown>;
  actor?: SubjectReference;
  createdAt: ISODateString;
  dispatchedAt?: ISODateString;
}

export interface BusinessDiagnosticsSnapshot {
  outboxPending: number;
  recentLedgerTransactions: number;
  policyDenialsByAction: Record<string, number>;
}
