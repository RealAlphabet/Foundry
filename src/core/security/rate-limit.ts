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

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds?: number;
  resetAt: string;
}

export interface RateLimitStore {
  consume(input: RateLimitConsumeInput): Promise<RateLimitDecision>;
}

export type RateLimitKeyFactory = (context: SecurityContext) => string | string[];

export interface RateLimitCheckOptions extends RateLimitRule {
  name?: string;
  store: RateLimitStore;
  key: RateLimitKeyFactory;
  reason?: string;
  message?: string;
}

export class RateLimitCheck implements SecurityCheck {
  readonly name: string;

  constructor(private readonly options: RateLimitCheckOptions) {
    this.name = options.name ?? "rate_limit";
  }

  async evaluate(context: SecurityContext): Promise<SecurityDecision> {
    const keys = this.toKeys(this.options.key(context));
    let strictestDecision: RateLimitDecision | null = null;

    for (const key of keys) {
      const decision = await this.options.store.consume({
        key,
        now: context.now,
        capacity: this.options.capacity,
        refillPeriodMs: this.options.refillPeriodMs,
        cost: this.options.cost
      });

      if (!decision.allowed) {
        strictestDecision = this.pickStrictest(strictestDecision, decision);
      }
    }

    if (strictestDecision) {
      return {
        effect: "deny",
        reason: this.options.reason ?? "rate_limited",
        message: this.options.message ?? "Too many attempts",
        retryAfterSeconds: strictestDecision.retryAfterSeconds
      };
    }

    return { effect: "allow" };
  }

  private toKeys(value: string | string[]): string[] {
    return Array.isArray(value) ? value : [value];
  }

  private pickStrictest(
    current: RateLimitDecision | null,
    candidate: RateLimitDecision
  ): RateLimitDecision {
    if (!current) {
      return candidate;
    }

    return (candidate.retryAfterSeconds ?? 0) > (current.retryAfterSeconds ?? 0)
      ? candidate
      : current;
  }
}
