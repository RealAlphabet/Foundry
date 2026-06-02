export interface BusinessBalance { walletId: string; currencyId: string; amount: string }
export interface BusinessWallet { id: string; ownerId: string; createdAt: string }
export interface BusinessInventoryItem { id: string; definitionId: string; ownerId: string; quantity: number; metadata: Record<string, unknown>; createdAt: string }
export interface BusinessEntitlement { id: string; key: string; subjectId: string; expiresAt?: string; createdAt: string }
export interface BusinessSubscription { id: string; subjectId: string; planId: string; status: string; startsAt: string; expiresAt?: string; cancelledAt?: string }
export interface BusinessCurrency { id: string; code: string; displayName: string; decimals: number; transferable: boolean; createdAt: string }
export type BusinessPolicySetMode = "all" | "any";
export type BusinessPolicyRefMode = "required" | "advisory";
export interface BusinessPolicyRef { name: string; config?: unknown; mode?: BusinessPolicyRefMode }
export interface BusinessPolicySet { mode?: BusinessPolicySetMode; refs: BusinessPolicyRef[] }
export interface BusinessProduct { id: string; key: string; displayName: string; grants: unknown[]; policies?: BusinessPolicySet; createdAt: string }
export interface BusinessPlan { id: string; key: string; displayName: string; grants: unknown[]; policies?: BusinessPolicySet; createdAt: string }
