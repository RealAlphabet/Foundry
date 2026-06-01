import type { SecurityCheck, SecurityContext, SecurityDecision } from "./security-types.js";

export interface RateLimitRule {
  capacity: number;
  refillPeriodMs: number;
  cost?: number;
}

export interface RateLimitConsumeInput extends RateLimitRule {
  key: string;
  now: Date;
}

export interface RateLimitBucket extends RateLimitRule {
  key: string;
}

export interface RateLimitConsumeManyInput {
  buckets: RateLimitBucket[];
  now: Date;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds?: number;
  resetAt: string;
  blockedKey?: string;
}

export interface RateLimitStore {
  consume(input: RateLimitConsumeInput): Promise<RateLimitDecision>;
  consumeMany(input: RateLimitConsumeManyInput): Promise<RateLimitDecision>;
}

export type RateLimitKeyFactory = (context: SecurityContext) => string | string[];
export type RateLimitBucketFactory = (context: SecurityContext) => Array<RateLimitBucket | undefined | null | false>;

export interface RateLimitCheckOptions extends RateLimitRule {
  name?: string;
  store: RateLimitStore;
  key?: RateLimitKeyFactory;
  buckets?: RateLimitBucketFactory;
  reason?: string;
  message?: string;
}

export class RateLimitCheck implements SecurityCheck {
  readonly name: string;

  constructor(private readonly options: RateLimitCheckOptions) {
    this.name = options.name ?? "rate_limit";
  }

  async evaluate(context: SecurityContext): Promise<SecurityDecision> {
    const buckets = this.createBuckets(context);
    if (buckets.length === 0) {
      return { effect: "allow" };
    }

    const decision = await this.options.store.consumeMany({
      buckets,
      now: context.now
    });

    if (!decision.allowed) {
      return {
        effect: "deny",
        reason: this.options.reason ?? "rate_limited",
        message: this.options.message ?? "Too many attempts",
        retryAfterSeconds: decision.retryAfterSeconds
      };
    }

    return { effect: "allow" };
  }

  private createBuckets(context: SecurityContext): RateLimitBucket[] {
    if (this.options.buckets) {
      return this.options.buckets(context).filter((bucket): bucket is RateLimitBucket => Boolean(bucket));
    }

    if (!this.options.key) {
      return [];
    }

    return this.toKeys(this.options.key(context)).map((key) => ({
      key,
      capacity: this.options.capacity,
      refillPeriodMs: this.options.refillPeriodMs,
      cost: this.options.cost
    }));
  }

  private toKeys(value: string | string[]): string[] {
    return Array.isArray(value) ? value : [value];
  }
}
