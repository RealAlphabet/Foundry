import type { FoundryObservability } from "foundry-observability";
import { assertMinorUnitAmount } from "./amounts.js";
import { BusinessError } from "./errors.js";
import {
  addDays,
  assertSameSubject,
  validateGrants
} from "./business-validators.js";
import { assertBusinessPolicies } from "./policy-enforcement.js";
import type { BusinessPolicyRegistry } from "./policies.js";
import type { GrantService } from "./grant-service.js";
import type { BusinessEventPublisher } from "./outbox-services.js";
import type { BusinessRepositories } from "./repositories.js";
import type {
  AmountPolicy,
  BusinessId,
  CursorPagination,
  PaginatedResult,
  Plan,
  SubjectReference,
  Subscription
} from "./types.js";
import type { WalletResolutionContext } from "./wallet-resolution.js";

export class SubscriptionService {
  constructor(
    private readonly repos: BusinessRepositories,
    private readonly grants: GrantService,
    private readonly events: BusinessEventPublisher,
    private readonly policies: BusinessPolicyRegistry,
    private readonly amountPolicy: AmountPolicy,
    private readonly observability: FoundryObservability
  ) {}

  async createPlan(input: Omit<Plan, "id" | "createdAt">): Promise<Plan> {
    if (input.priceAmount) assertMinorUnitAmount(input.priceAmount, this.amountPolicy);
    validateGrants(input.grants, this.amountPolicy);
    return this.repos.plans.create(input);
  }

  plans(): Promise<Plan[]> {
    return this.repos.plans.list();
  }

  async create(subject: SubjectReference, planId: BusinessId, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const operation = async () => {
        const plan = await this.repos.plans.findById(planId);
        if (!plan) throw new BusinessError("Plan not found", "plan_not_found");
        await assertBusinessPolicies({
          action: "plan.subscribe",
          subject,
          target: { type: "plan", value: plan },
          repos: this.repos,
          policies: this.policies,
          events: this.events,
          observability: this.observability
        });
        const startsAt = new Date().toISOString();
        const expiresAt = plan.durationDays ? addDays(new Date(), plan.durationDays).toISOString() : undefined;
        const subscription = await this.repos.subscriptions.create({
          subject,
          planId,
          status: "active",
          startsAt,
          expiresAt,
          cancelAtPeriodEnd: false
        });
        await this.grants.apply(subject, plan.grants, { referenceType: "subscription", referenceId: subscription.id, ...options });
        await this.events.emit("subscription.created", { subscriptionId: subscription.id }, subject);
        this.observability.metrics.increment("foundry.business.subscription.created", 1, { planId });
        return subscription;
      };

      if (options.idempotencyKey) {
        return this.runIdempotent("subscription.create", options.idempotencyKey, operation);
      }
      return operation();
    });
  }

  list(subject: SubjectReference, options: CursorPagination = {}): Promise<PaginatedResult<Subscription>> {
    return this.repos.subscriptions.listBySubject(subject, options);
  }

  async renew(subject: SubjectReference, subscriptionId: BusinessId, options: { idempotencyKey?: string } & WalletResolutionContext = {}): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const operation = async () => {
        const subscription = await this.repos.subscriptions.findById(subscriptionId);
        if (!subscription) throw new BusinessError("Subscription not found", "subscription_not_found");
        assertSameSubject(subject, subscription.subject);
        if (subscription.status !== "active") throw new BusinessError("Subscription is not active", "subscription_not_active");

        const plan = await this.repos.plans.findById(subscription.planId);
        if (!plan) throw new BusinessError("Plan not found", "plan_not_found");

        const nowDate = new Date();
        const base = subscription.expiresAt && subscription.expiresAt > nowDate.toISOString() ? new Date(subscription.expiresAt) : nowDate;
        const expiresAt = plan.durationDays ? addDays(base, plan.durationDays).toISOString() : undefined;
        const renewed = await this.repos.subscriptions.update({
          id: subscription.id,
          status: "active",
          expiresAt: expiresAt ?? null,
          cancelAtPeriodEnd: false,
          cancelledAt: null
        });

        await this.grants.apply(subscription.subject, plan.grants, { referenceType: "subscription_renewal", referenceId: renewed.id, ...options });
        await this.events.emit("subscription.renewed", { subscriptionId: renewed.id, planId: plan.id, expiresAt: renewed.expiresAt }, subscription.subject);
        this.observability.metrics.increment("foundry.business.subscription.renewed", 1, { planId: plan.id });
        return renewed;
      };

      if (options.idempotencyKey) {
        return this.runIdempotent(`subscription.renew:${subscriptionId}`, options.idempotencyKey, operation);
      }
      return operation();
    });
  }

  async cancelAtPeriodEnd(subject: SubjectReference, subscriptionId: BusinessId): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const subscription = await this.repos.subscriptions.findById(subscriptionId);
      if (!subscription) throw new BusinessError("Subscription not found", "subscription_not_found");
      assertSameSubject(subject, subscription.subject);
      if (subscription.status !== "active") throw new BusinessError("Subscription is not active", "subscription_not_active");
      if (!subscription.expiresAt) throw new BusinessError("Subscription has no period end", "subscription_has_no_period_end");

      const updated = await this.repos.subscriptions.update({
        id: subscription.id,
        cancelAtPeriodEnd: true,
        cancelledAt: new Date().toISOString()
      });
      await this.events.emit("subscription.cancel_at_period_end", { subscriptionId: updated.id, expiresAt: updated.expiresAt }, subscription.subject);
      return updated;
    });
  }

  async cancelNow(subject: SubjectReference, subscriptionId: BusinessId): Promise<Subscription> {
    return this.repos.transactions.run(async () => {
      const subscription = await this.repos.subscriptions.findById(subscriptionId);
      if (!subscription) throw new BusinessError("Subscription not found", "subscription_not_found");
      assertSameSubject(subject, subscription.subject);
      if (subscription.status !== "active") throw new BusinessError("Subscription is not active", "subscription_not_active");
      const cancelled = await this.repos.subscriptions.update({
        id: subscription.id,
        status: "cancelled",
        cancelAtPeriodEnd: false,
        cancelledAt: new Date().toISOString()
      });
      await this.events.emit("subscription.cancelled", { subscriptionId: cancelled.id }, subscription.subject);
      return cancelled;
    });
  }

  async expireDue(options: { now?: Date; limit?: number } = {}): Promise<number> {
    return this.repos.transactions.run(async () => {
      const expired = await this.repos.subscriptions.listActiveExpired((options.now ?? new Date()).toISOString(), options.limit);
      for (const subscription of expired) {
        const updated = await this.repos.subscriptions.update({
          id: subscription.id,
          status: "expired",
          cancelAtPeriodEnd: false
        });
        await this.events.emit("subscription.expired", { subscriptionId: updated.id, planId: updated.planId }, updated.subject);
      }
      if (expired.length > 0) {
        this.observability.metrics.increment("foundry.business.subscription.expired", expired.length);
      }
      return expired.length;
    });
  }

  private async runIdempotent<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    const existing = await this.repos.idempotency.find(scope, key);
    if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
    if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
    await this.repos.idempotency.create({ scope, key, status: "started" });
    const result = await work();
    await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
    return result;
  }
}
