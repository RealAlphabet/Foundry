import type { DataStore } from "foundry-data";
import type {
  RateLimitBucket,
  RateLimitConsumeInput,
  RateLimitConsumeManyInput,
  RateLimitDecision,
  RateLimitStore
} from "../../../security/index.js";
import { authRateLimitEntity } from "../../../entities.js";
import type { PreviewDecision, RateLimitRecord } from "../mappers.js";
import { RATE_LIMIT_TOKEN_SCALE } from "../repository-utils.js";

export class DataRateLimitStore implements RateLimitStore {
  constructor(private readonly data: DataStore) {}

  consume(input: RateLimitConsumeInput): Promise<RateLimitDecision> {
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
    return this.data.transaction.run(async () => {
      const decisions = await Promise.all(input.buckets.map((bucket) => this.preview(bucket, input.now)));
      const blocked = decisions
        .filter((decision) => !decision.allowed)
        .sort((left, right) => (right.retryAfterSeconds ?? 0) - (left.retryAfterSeconds ?? 0))[0];
      if (blocked) return blocked;

      for (const decision of decisions) {
        const existing = await this.findBucket(decision.key);
        if (existing) {
          await this.data.repo(authRateLimitEntity).update(existing.id, {
            tokens: decision.tokensAfterConsume,
            updatedAtMs: input.now.getTime()
          });
        } else {
          await this.data.repo(authRateLimitEntity).create({
            bucketKey: decision.key,
            tokens: decision.tokensAfterConsume,
            updatedAtMs: input.now.getTime()
          });
        }
      }

      const strictest = decisions.sort((left, right) => left.remaining - right.remaining)[0];
      return {
        allowed: true,
        remaining: strictest?.remaining ?? 0,
        resetAt: strictest?.resetAt ?? input.now.toISOString()
      };
    });
  }

  private async preview(bucket: RateLimitBucket, timestamp: Date): Promise<PreviewDecision> {
    const nowMs = timestamp.getTime();
    const row = await this.findBucket(bucket.key);
    const cost = (bucket.cost ?? 1) * RATE_LIMIT_TOKEN_SCALE;
    const capacity = bucket.capacity * RATE_LIMIT_TOKEN_SCALE;
    const refillRatePerMs = capacity / bucket.refillPeriodMs;
    const current = row ?? {
      bucketKey: bucket.key,
      tokens: capacity,
      updatedAtMs: nowMs
    };
    const elapsedMs = Math.max(0, nowMs - current.updatedAtMs);
    const tokens = Math.min(capacity, Math.floor(current.tokens + elapsedMs * refillRatePerMs));

    if (tokens < cost) {
      const missing = cost - tokens;
      const retryAfterSeconds = Math.ceil(missing / refillRatePerMs / 1000);
      return {
        allowed: false,
        remaining: Math.floor(tokens / RATE_LIMIT_TOKEN_SCALE),
        retryAfterSeconds,
        resetAt: new Date(nowMs + retryAfterSeconds * 1000).toISOString(),
        blockedKey: bucket.key,
        key: bucket.key,
        tokensAfterConsume: tokens
      };
    }

    const remaining = tokens - cost;
    const resetAfterMs = (capacity - remaining) / refillRatePerMs;
    return {
      allowed: true,
      remaining: Math.floor(remaining / RATE_LIMIT_TOKEN_SCALE),
      resetAt: new Date(nowMs + resetAfterMs).toISOString(),
      key: bucket.key,
      tokensAfterConsume: remaining
    };
  }

  private async findBucket(bucketKey: string): Promise<RateLimitRecord | null> {
    const rows = await this.data.repo(authRateLimitEntity).list({
      where: { bucketKey },
      limit: 1
    });
    return rows[0] ?? null;
  }
}

