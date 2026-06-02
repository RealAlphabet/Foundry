export interface BusinessSubjectReference { type: string; id: string }
export interface BusinessBalance { walletId: string; currencyId: string; amount: string }
export interface BusinessWallet { id: string; owner: BusinessSubjectReference; createdAt: string }
export interface BusinessInventoryItem { id: string; definitionId: string; owner: BusinessSubjectReference; quantity: number; metadata: Record<string, unknown>; createdAt: string }
export interface BusinessEntitlement { id: string; key: string; subject: BusinessSubjectReference; expiresAt?: string; createdAt: string }
export interface BusinessSubscription { id: string; subject: BusinessSubjectReference; planId: string; status: string; startsAt: string; expiresAt?: string; cancelAtPeriodEnd: boolean; cancelledAt?: string }
export interface BusinessCurrency { id: string; code: string; displayName: string; decimals: number; transferable: boolean; createdAt: string }
export type BusinessPolicySetMode = "all" | "any";
export type BusinessPolicyRefMode = "required" | "advisory";
export interface BusinessPolicyRef { name: string; config?: unknown; mode?: BusinessPolicyRefMode }
export interface BusinessPolicySet { mode?: BusinessPolicySetMode; refs: BusinessPolicyRef[] }
export type BusinessAcquisitionRequirement =
  | { type: "wallet.currency"; currencyId: string; amount: string }
  | { type: "payment.price"; priceRef: string };
export interface BusinessAcquisitionOption {
  key: string;
  displayName?: string;
  requirements: BusinessAcquisitionRequirement[];
  policies?: BusinessPolicySet;
}
export interface BusinessProduct { id: string; key: string; displayName: string; grants: unknown[]; acquisitionOptions?: BusinessAcquisitionOption[]; policies?: BusinessPolicySet; createdAt: string }
export interface BusinessPrice { id: string; key: string; currencyCode: string; amount: string; decimals: number; active: boolean; createdAt: string }
export interface BusinessQuoteAmount { priceRef: string; priceId?: string; currencyCode: string; amount: string; decimals: number }
export interface BusinessQuote {
  id: string;
  subject: BusinessSubjectReference;
  productId: string;
  optionKey: string;
  requirements: BusinessAcquisitionRequirement[];
  amounts: BusinessQuoteAmount[];
  status: "open" | "expired" | "completed";
  expiresAt: string;
  createdAt: string;
}
export interface BusinessPurchase {
  id: string;
  subject: BusinessSubjectReference;
  productId: string;
  optionKey: string;
  quoteId?: string;
  status: "completed" | "payment_required" | "cancelled";
  createdAt: string;
  completedAt?: string;
}
export type BusinessProductPurchaseResult =
  | { status: "completed"; product: BusinessProduct; purchase: BusinessPurchase }
  | { status: "payment_required"; product: BusinessProduct; purchase: BusinessPurchase; quote: BusinessQuote };
export interface BusinessPlan { id: string; key: string; groupKey?: string; displayName: string; grants: unknown[]; policies?: BusinessPolicySet; createdAt: string }
export interface BusinessIdempotentRequest { idempotencyKey?: string }
export interface BusinessGrantDestinationRequest extends BusinessIdempotentRequest { walletsByCurrencyId?: Record<string, string> }
export interface BusinessPaginationRequest { limit?: number; cursor?: string }
export interface BusinessPaginatedResult<TItem> { items: TItem[]; nextCursor?: string }
export interface BusinessAccessCheckOptions { now?: Date | string }
export interface BusinessProductPurchaseRequest extends BusinessIdempotentRequest {
  optionKey: string;
  walletsByCurrencyId?: Record<string, string>;
  spendWalletsByCurrencyId?: Record<string, string>;
  grantWalletsByCurrencyId?: Record<string, string>;
}
