import type {
  RateLimitBucket,
  RateLimitConsumeInput,
  RateLimitConsumeManyInput,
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
    return this.consumeMany({
      now: input.now,
      buckets: [
        {
          key: input.key,
          capacity: input.capacity,
          refillPeriodMs: input.refillPeriodMs,
          cost: input.cost
        }
      ]
    });
  }

  async consumeMany(input: RateLimitConsumeManyInput): Promise<RateLimitDecision> {
    const decisions = input.buckets.map((bucket) => this.preview(bucket, input.now));
    const blocked = decisions
      .filter((decision) => !decision.allowed)
      .sort((left, right) => (right.retryAfterSeconds ?? 0) - (left.retryAfterSeconds ?? 0))[0];

    if (blocked) {
      return blocked;
    }

    for (const decision of decisions) {
      this.buckets.set(decision.key, {
        tokens: decision.tokensAfterConsume,
        updatedAtMs: input.now.getTime()
      });
    }

    const strictest = decisions.sort((left, right) => left.remaining - right.remaining)[0];
    return {
      allowed: true,
      remaining: strictest?.remaining ?? 0,
      resetAt: strictest?.resetAt ?? input.now.toISOString()
    };
  }

  private preview(bucket: RateLimitBucket, now: Date) {
    const nowMs = now.getTime();
    const cost = bucket.cost ?? 1;
    const refillRatePerMs = bucket.capacity / bucket.refillPeriodMs;
    const current = this.buckets.get(bucket.key) ?? {
      tokens: bucket.capacity,
      updatedAtMs: nowMs
    };
    const elapsedMs = Math.max(0, nowMs - current.updatedAtMs);
    const tokens = Math.min(bucket.capacity, current.tokens + elapsedMs * refillRatePerMs);

    if (tokens < cost) {
      const missing = cost - tokens;
      const retryAfterSeconds = Math.ceil(missing / refillRatePerMs / 1000);

      return {
        allowed: false,
        remaining: Math.floor(tokens),
        retryAfterSeconds,
        resetAt: new Date(nowMs + retryAfterSeconds * 1000).toISOString(),
        blockedKey: bucket.key,
        key: bucket.key,
        tokensAfterConsume: tokens
      };
    }

    const remaining = tokens - cost;
    const resetAfterMs = (bucket.capacity - remaining) / refillRatePerMs;
    return {
      allowed: true,
      remaining: Math.floor(remaining),
      resetAt: new Date(nowMs + resetAfterMs).toISOString(),
      key: bucket.key,
      tokensAfterConsume: remaining
    };
  }
}
