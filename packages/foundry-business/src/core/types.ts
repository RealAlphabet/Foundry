export type BusinessId = string;
export type ISODateString = string;

export interface SubjectReference {
  type: string;
  id: string;
}

export interface AmountPolicy {
  maxDigits: number;
}

export interface CursorPagination {
  limit?: number;
  cursor?: string;
}

export interface PaginatedResult<TItem> {
  items: TItem[];
  nextCursor?: string;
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

export type AcquisitionRequirement =
  | { type: "wallet.currency"; currencyId: BusinessId; amount: string }
  | { type: "payment.price"; priceRef: string };

export interface AcquisitionOption {
  key: string;
  displayName?: string;
  requirements: AcquisitionRequirement[];
  policies?: BusinessPolicySet;
}

export interface Product {
  id: BusinessId;
  key: string;
  displayName: string;
  grants: Grant[];
  acquisitionOptions?: AcquisitionOption[];
  policies?: BusinessPolicySet;
  createdAt: ISODateString;
}

export interface Price {
  id: BusinessId;
  key: string;
  currencyCode: string;
  amount: string;
  decimals: number;
  active: boolean;
  createdAt: ISODateString;
}

export interface QuoteAmount {
  priceRef: string;
  priceId?: BusinessId;
  currencyCode: string;
  amount: string;
  decimals: number;
}

export type QuoteStatus = "open" | "expired" | "completed";

export interface Quote {
  id: BusinessId;
  subject: SubjectReference;
  productId: BusinessId;
  optionKey: string;
  requirements: AcquisitionRequirement[];
  amounts: QuoteAmount[];
  status: QuoteStatus;
  expiresAt: ISODateString;
  createdAt: ISODateString;
}

export type PurchaseStatus = "completed" | "payment_required" | "cancelled";

export interface Purchase {
  id: BusinessId;
  subject: SubjectReference;
  productId: BusinessId;
  optionKey: string;
  quoteId?: BusinessId;
  status: PurchaseStatus;
  createdAt: ISODateString;
  completedAt?: ISODateString;
}

export type ProductPurchaseResult =
  | { status: "completed"; product: Product; purchase: Purchase }
  | { status: "payment_required"; product: Product; purchase: Purchase; quote: Quote };

export interface PurchaseSettlement {
  product: Product;
  purchase: Purchase;
  quote: Quote;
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
  cancelAtPeriodEnd: boolean;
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
  openQuotes: number;
  expiredOpenQuotes: number;
  paymentRequiredPurchases: number;
  policyDenialsByAction: Record<string, number>;
}
