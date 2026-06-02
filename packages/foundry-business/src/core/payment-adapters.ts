import type { Quote } from "./types.js";

export interface PaymentCheckout {
  provider: string;
  providerReference: string;
  redirectUrl?: string;
  clientSecret?: string;
  metadata?: Record<string, unknown>;
}

export interface VerifiedPaymentWebhook {
  provider: string;
  providerReference: string;
  quoteId: string;
  paid: boolean;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface PaymentProviderAdapter<TWebhook = unknown> {
  name: string;
  createCheckout(quote: Quote): Promise<PaymentCheckout>;
  verifyWebhook(payload: TWebhook): Promise<VerifiedPaymentWebhook>;
}
