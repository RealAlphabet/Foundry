import type { Database as SQLiteDatabase } from "better-sqlite3";
import type {
  RateLimitBucket,
  RateLimitConsumeInput,
  RateLimitConsumeManyInput,
  RateLimitDecision,
  RateLimitStore
} from "../../core/security/index.js";

type BucketRow = {
  key: string;
  tokens: number;
  updated_at_ms: number;
};

type PreviewDecision = RateLimitDecision & {
  key: string;
  tokensAfterConsume: number;
};

export class SQLiteRateLimitStore implements RateLimitStore {
  constructor(private readonly db: SQLiteDatabase) {}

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
    return this.db.transaction(() => {
      const decisions = input.buckets.map((bucket) => this.preview(bucket, input.now));
      const blocked = decisions
        .filter((decision) => !decision.allowed)
        .sort((left, right) => (right.retryAfterSeconds ?? 0) - (left.retryAfterSeconds ?? 0))[0];

      if (blocked) return blocked;

      for (const decision of decisions) {
        this.db.prepare(`
          INSERT INTO rate_limit_buckets (key, tokens, updated_at_ms)
          VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET
            tokens = excluded.tokens,
            updated_at_ms = excluded.updated_at_ms
        `).run(decision.key, decision.tokensAfterConsume, input.now.getTime());
      }

      const strictest = decisions.sort((left, right) => left.remaining - right.remaining)[0];
      return {
        allowed: true,
        remaining: strictest?.remaining ?? 0,
        resetAt: strictest?.resetAt ?? input.now.toISOString()
      };
    })();
  }

  private preview(bucket: RateLimitBucket, now: Date): PreviewDecision {
    const nowMs = now.getTime();
    const row = this.db.prepare("SELECT * FROM rate_limit_buckets WHERE key = ?").get(bucket.key) as BucketRow | undefined;
    const cost = bucket.cost ?? 1;
    const refillRatePerMs = bucket.capacity / bucket.refillPeriodMs;
    const current = row ?? { key: bucket.key, tokens: bucket.capacity, updated_at_ms: nowMs };
    const elapsedMs = Math.max(0, nowMs - current.updated_at_ms);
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
