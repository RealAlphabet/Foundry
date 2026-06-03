import { createNoopObservability, type FoundryObservability } from "foundry-observability";
import type { AclContext, AclDecision, AclResource, AclSubject } from "foundry-acl";
import type { PolicyContext, PolicyEngine, PolicyEvaluationResult, PolicySet } from "foundry-policy";
import type {
  ActionCheck,
  ActionContext,
  ActionDefinition,
  ActionHooks,
  ActionAclMode,
  ActionAclPipelinePort,
  ActionInterruption,
  ActionName,
  ActionPipelineOptions,
  ActionRunOptions,
  ActionRunner,
  ActionSecurityPort,
  ActionTransactionManager,
  ActionTransactionMode,
  NormalizedActionContext
} from "./action-types.js";
import type { SecurityChallenge } from "../security/security-types.js";

export class ActionPipelineError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode = 500
  ) {
    super(message);
  }
}

export class ActionPipeline implements ActionRunner {
  private readonly definitions = new Map<string, ActionDefinition>();
  private readonly observability: FoundryObservability;
  private readonly security?: ActionSecurityPort;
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

      const checkInterruption = await this.evaluateChecks(checks, normalized);
      if (checkInterruption) {
        await this.recordInterruption(hooks, normalized, checkInterruption, started);
        span.end();
        return checkInterruption;
      }

      const result = await this.executeWithTransaction(transaction, transactionManager, handler);
      if (consumeFlowOnSuccess && normalized.flowId) {
        await this.security?.consumeFlow({
          flowId: normalized.flowId,
          action,
          subjectKey: normalized.subjectKey,
          actorId: normalized.actorId,
          sessionId: normalized.sessionId,
          userId: normalized.userId,
          email: normalized.email,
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
      actorId: context.actorId,
      sessionId: context.sessionId,
      userId: context.userId,
      email: context.email,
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
    context: NormalizedActionContext
  ): Promise<ActionInterruption | null> {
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
      return {
        status: "challenge_required",
        flowId: decision.flowId,
        challenges: [decision.challenge],
        expiresAt: decision.expiresAt
      };
    }
    return null;
  }

  private async executeWithTransaction<T>(
    transaction: ActionTransactionMode,
    transactionManager: ActionTransactionManager | undefined,
    handler: () => Promise<T> | T
  ): Promise<T> {
    if (transaction === "none") {
      return handler();
    }
    if (!transactionManager) {
      if (transaction === "required") {
        throw new ActionPipelineError(
          "Action requires a transaction manager",
          "action_transaction_required"
        );
      }
      return handler();
    }
    return transactionManager.run(handler);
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

function toPolicyContext(context: NormalizedActionContext): PolicyContext {
  return {
    action: context.action,
    subject: context.userId ? { type: "user", id: context.userId } : undefined,
    actor: context.actorId ? { type: "user", id: context.actorId } : undefined,
    subjectKey: context.subjectKey,
    actorId: context.actorId,
    userId: context.userId,
    target: context.target,
    request: context.request,
    now: context.startedAt,
    metadata: context.metadata
  };
}

function policyResultToInterruption(result: PolicyEvaluationResult): ActionInterruption | null {
  if ("allowed" in result && result.allowed) {
    return null;
  }
  if ("challenge" in result) {
    return {
      status: "challenge_required",
      flowId: result.flowId,
      challenges: [result.challengeDefinition as SecurityChallenge],
      expiresAt: result.expiresAt
    };
  }
  return {
    status: "blocked",
    reason: result.reason,
    message: result.publicMessage ?? result.message,
    retryAfterSeconds: result.retryAfterSeconds
  };
}

function toAclSubject(context: NormalizedActionContext): AclSubject | undefined {
  if (context.userId) return { type: "user", id: context.userId };
  if (context.actorId) return { type: "actor", id: context.actorId };
  return undefined;
}

function toAclRequest(context: NormalizedActionContext): AclContext["request"] {
  return {
    method: context.request?.method,
    path: context.request?.path,
    route: context.request?.route,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent
  };
}

function toAclContext(
  context: NormalizedActionContext,
  subject: AclSubject,
  resource: AclResource
): AclContext {
  return {
    subject,
    action: context.action,
    resource,
    request: toAclRequest(context),
    metadata: context.metadata,
    now: context.startedAt
  };
}

function aclDecisionToInterruption(decision: AclDecision): ActionInterruption | null {
  if (decision.allowed) return null;
  return {
    status: "blocked",
    reason: decision.reason,
    message: decision.publicMessage
  };
}

function mergePolicySets(
  first: PolicySet | undefined,
  second: PolicySet | undefined
): PolicySet | undefined {
  if (!first?.refs.length) return second;
  if (!second?.refs.length) return first;
  return {
    mode: "all",
    refs: [...first.refs, ...second.refs]
  };
}

function normalizeContext(action: ActionName, context: ActionContext): NormalizedActionContext {
  return {
    ...context,
    action,
    email: context.email?.toLowerCase(),
    metadata: context.metadata ?? {},
    startedAt: new Date()
  };
}

function mergeHooks(...items: Array<ActionHooks | undefined>): Required<ActionHooks> {
  return {
    beforeAction: composeHooks(items.map((item) => item?.beforeAction)),
    afterAction: composeHooks(items.map((item) => item?.afterAction)),
    onDenied: composeHooks(items.map((item) => item?.onDenied)),
    onChallenge: composeHooks(items.map((item) => item?.onChallenge)),
    onCommitted: composeHooks(items.map((item) => item?.onCommitted)),
    onError: composeHooks(items.map((item) => item?.onError))
  };
}

function composeHooks<THook extends (...args: any[]) => Promise<void> | void>(
  hooks: Array<THook | undefined>
): THook {
  return (async (...args: Parameters<THook>) => {
    for (const hook of hooks) {
      await hook?.(...args);
    }
  }) as THook;
}

async function callHook<THook extends (...args: any[]) => Promise<void> | void>(
  hook: THook,
  ...args: Parameters<THook>
): Promise<void> {
  await hook(...args);
}
