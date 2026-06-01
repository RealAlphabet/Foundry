import type {
  RateLimitConsumeInput,
  RateLimitDecision,
  RateLimitStore
} from "../../core/security/index.js";

interface BucketState {
  tokens: number;
  updatedAtMs: number;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, BucketState>();

  async consume(input: RateLimitConsumeInput): Promise<RateLimitDecision> {
    const nowMs = input.now.getTime();
    const cost = input.cost ?? 1;
    const refillRatePerMs = input.capacity / input.refillPeriodMs;
    const current = this.buckets.get(input.key) ?? {
      tokens: input.capacity,
      updatedAtMs: nowMs
    };
    const elapsedMs = Math.max(0, nowMs - current.updatedAtMs);
    const tokens = Math.min(input.capacity, current.tokens + elapsedMs * refillRatePerMs);

    if (tokens < cost) {
      const missing = cost - tokens;
      const retryAfterSeconds = Math.ceil(missing / refillRatePerMs / 1000);
      this.buckets.set(input.key, {
        tokens,
        updatedAtMs: nowMs
      });

      return {
        allowed: false,
        remaining: Math.floor(tokens),
        retryAfterSeconds,
        resetAt: new Date(nowMs + retryAfterSeconds * 1000).toISOString()
      };
    }

    const remaining = tokens - cost;
    this.buckets.set(input.key, {
      tokens: remaining,
      updatedAtMs: nowMs
    });

    const resetAfterMs = (input.capacity - remaining) / refillRatePerMs;
    return {
      allowed: true,
      remaining: Math.floor(remaining),
      resetAt: new Date(nowMs + resetAfterMs).toISOString()
    };
  }
}
