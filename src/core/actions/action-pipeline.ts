import { createNoopObservability, type FoundryObservability } from "foundry-observability";
import type { AclResource, AclSubject } from "foundry-acl";
import type { PolicyEngine, PolicySet } from "foundry-policy";
import type {
  ActionCheck,
  ActionContext,
  ActionDecision,
  ActionDefinition,
  ActionHooks,
  ActionAclMode,
  ActionChallenge,
  ActionChallengeMode,
  ActionAclPipelinePort,
  ActionInterruption,
  ActionName,
  ActionPipelineOptions,
  ActionRunOptions,
  ActionRunner,
  ActionSecurityPort,
  ActionTransactionManager,
  NormalizedActionContext
} from "./action-types.js";
import { ActionPipelineError } from "./action-errors.js";
import { aclDecisionToInterruption, toAclContext, toAclRequest, toAclSubject } from "./acl-evaluation.js";
import { normalizeContext } from "./context.js";
import { callHook, mergeHooks } from "./hooks.js";
import { mergePolicySets, policyResultToInterruption, toPolicyContext } from "./policy-evaluation.js";
import { executeWithTransaction } from "./transactions.js";

export class ActionPipeline implements ActionRunner {
  private readonly definitions = new Map<string, ActionDefinition>();
  private readonly observability: FoundryObservability;
  private security?: ActionSecurityPort;
  private readonly policies?: PolicyEngine;
  private readonly acl?: ActionAclPipelinePort;
  private readonly transactionManager?: ActionTransactionManager;
  private readonly globalHooks?: ActionHooks;

  constructor(options: ActionPipelineOptions = {}) {
    this.observability = options.observability ?? createNoopObservability();
    this.security = options.security;
    this.policies = options.policies;
    this.acl = options.acl;
    this.transactionManager = options.transactionManager;
    this.globalHooks = options.hooks;
    for (const definition of options.definitions ?? []) {
      this.register(definition);
    }
  }

  register(definition: ActionDefinition): void {
    if (this.definitions.has(definition.name)) {
      throw new ActionPipelineError(`Action already registered: ${definition.name}`, "action_already_registered");
    }
    this.definitions.set(definition.name, definition);
  }

  setSecurity(security: ActionSecurityPort | undefined): void {
    this.security = security;
  }

  async run<T>(
    action: ActionName,
    context: ActionContext,
    handler: () => Promise<T> | T,
    options: ActionRunOptions = {}
  ): Promise<T | ActionInterruption> {
    const definition = this.definitions.get(action);
    const normalized = normalizeContext(action, context);
    const hooks = mergeHooks(this.globalHooks, definition?.hooks, options.hooks);
    const transaction = options.transaction ?? definition?.transaction ?? "none";
    const transactionManager =
      options.transactionManager ?? definition?.transactionManager ?? this.transactionManager;
    const useSecurity = options.security ?? definition?.security ?? true;
    const policySet = mergePolicySets(definition?.policies, options.policies);
    const aclMode = options.acl ?? definition?.acl ?? "none";
    const checks = [...(definition?.checks ?? []), ...(options.checks ?? [])];
    const challengeMode = options.challengeMode ?? definition?.challengeMode ?? "first_required";
    const consumeFlowOnSuccess = options.consumeFlowOnSuccess ?? definition?.consumeFlowOnSuccess ?? false;
    const span = this.observability.tracer.startSpan("foundry.action.run", {
      action,
      transaction
    });

    await callHook(hooks.beforeAction, normalized);
    const started = Date.now();
    try {
      const securityInterruption = useSecurity ? await this.evaluateSecurity(action, normalized) : null;
      if (securityInterruption) {
        await this.recordInterruption(hooks, normalized, securityInterruption, started);
        span.end();
        return securityInterruption;
      }

      const policyInterruption = await this.evaluatePolicies(policySet, normalized);
      if (policyInterruption) {
        await this.recordInterruption(hooks, normalized, policyInterruption, started);
        span.end();
        return policyInterruption;
      }

      const aclInterruption = await this.evaluateAcl(aclMode, normalized);
      if (aclInterruption) {
        await this.recordInterruption(hooks, normalized, aclInterruption, started);
        span.end();
        return aclInterruption;
      }

      const checkInterruption = await this.evaluateChecks(checks, normalized, challengeMode);
      if (checkInterruption) {
        await this.recordInterruption(hooks, normalized, checkInterruption, started);
        span.end();
        return checkInterruption;
      }

      const result = await executeWithTransaction(transaction, transactionManager, handler);
      if (consumeFlowOnSuccess && normalized.flowId) {
        await this.security?.consumeFlow({
          flowId: normalized.flowId,
          action,
          subjectKey: normalized.subjectKey,
          subject: normalized.subject,
          actor: normalized.actor,
          actorId: normalized.actorId,
          ipAddress: normalized.ipAddress,
          userAgent: normalized.userAgent,
          target: normalized.target,
          request: normalized.request,
          metadata: normalized.metadata
        });
      }
      await callHook(hooks.onCommitted, normalized, result);
      await callHook(hooks.afterAction, normalized, result);
      this.recordMetrics(action, "completed", started);
      span.end();
      return result;
    } catch (error) {
      await callHook(hooks.onError, normalized, error);
      this.recordMetrics(action, "error", started);
      this.observability.logger.error({
        message: "Action failed",
        action,
        module: "foundry-core",
        error
      });
      span.end(error);
      throw error;
    }
  }

  private async evaluateSecurity(action: string, context: NormalizedActionContext): Promise<ActionInterruption | null> {
    if (!this.security) return null;
    return this.security.interruptIfNeeded(action, {
      flowId: context.flowId,
      subjectKey: context.subjectKey,
      subject: context.subject,
      actor: context.actor,
      actorId: context.actorId,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      target: context.target,
      request: context.request,
      metadata: context.metadata
    });
  }

  private async evaluatePolicies(
    set: PolicySet | undefined,
    context: NormalizedActionContext
  ): Promise<ActionInterruption | null> {
    if (!this.policies || !set?.refs.length) return null;
    const result = await this.policies.evaluate(set, toPolicyContext(context));
    return policyResultToInterruption(result);
  }

  private async evaluateAcl(
    mode: ActionAclMode,
    context: NormalizedActionContext
  ): Promise<ActionInterruption | null> {
    if (mode === "none") return null;
    if (!this.acl) {
      if (mode === "required") {
        throw new ActionPipelineError("Action requires an ACL engine", "action_acl_engine_required");
      }
      return null;
    }

    const subject = toAclSubject(context);
    if (!subject) {
      return mode === "required"
        ? { status: "blocked", reason: "acl_subject_required", message: "ACL subject is required" }
        : null;
    }

    if (!context.target) {
      return mode === "required"
        ? { status: "blocked", reason: "acl_target_required", message: "ACL target is required" }
        : null;
    }

    const resource = await this.resolveAclResource(context, subject);
    if (!resource) {
      return mode === "required"
        ? { status: "blocked", reason: "acl_resource_not_found", message: "ACL resource could not be resolved" }
        : null;
    }

    return aclDecisionToInterruption(await this.acl.engine.can(toAclContext(context, subject, resource)));
  }

  private async resolveAclResource(
    context: NormalizedActionContext,
    subject: AclSubject
  ): Promise<AclResource | null> {
    if (!context.target) return null;
    if (!this.acl?.resources) {
      return { type: context.target.type, id: context.target.id };
    }
    return this.acl.resources.resolve({
      subject,
      action: context.action,
      ref: context.target,
      request: toAclRequest(context),
      metadata: context.metadata,
      now: context.startedAt
    });
  }

  private async evaluateChecks(
    checks: ActionCheck[],
    context: NormalizedActionContext,
    challengeMode: ActionChallengeMode
  ): Promise<ActionInterruption | null> {
    const collected: ActionChallenge[] = [];
    let collectedFlowId: string | undefined;
    let collectedExpiresAt: string | undefined;

    for (const check of checks) {
      const decision = await check.evaluate(context);
      if (decision.effect === "allow") continue;
      if (decision.effect === "deny") {
        return {
          status: "blocked",
          reason: decision.reason,
          message: decision.message,
          retryAfterSeconds: decision.retryAfterSeconds
        };
      }

      const challenges = normalizeActionChallenges(decision);
      if (challengeMode === "collect_challenges") {
        collected.push(...challenges);
        collectedFlowId ??= decision.flowId;
        collectedExpiresAt ??= decision.expiresAt;
        continue;
      }

      return {
        status: "challenge_required",
        flowId: decision.flowId,
        challenges,
        expiresAt: decision.expiresAt
      };
    }

    if (collected.length > 0 && collectedFlowId && collectedExpiresAt) {
      return {
        status: "challenge_required",
        flowId: collectedFlowId,
        challenges: collected,
        expiresAt: collectedExpiresAt
      };
    }

    return null;
  }

  private async recordInterruption(
    hooks: Required<ActionHooks>,
    context: NormalizedActionContext,
    interruption: ActionInterruption,
    started: number
  ): Promise<void> {
    if (interruption.status === "blocked") {
      await callHook(hooks.onDenied, context, interruption);
    } else {
      await callHook(hooks.onChallenge, context, interruption);
    }
    await callHook(hooks.afterAction, context, interruption);
    this.recordMetrics(context.action, interruption.status, started);
  }

  private recordMetrics(action: string, status: string, started: number): void {
    const tags = { action, status };
    this.observability.metrics.increment("foundry.action.run", 1, tags);
    this.observability.metrics.observe("foundry.action.duration_ms", Date.now() - started, tags);
  }
}

function normalizeActionChallenges(
  decision: Extract<ActionDecision, { effect: "challenge" }>
): ActionChallenge[] {
  return decision.challenges ?? (decision.challenge ? [decision.challenge] : []);
}
