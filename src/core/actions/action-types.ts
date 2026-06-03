import type { FoundryObservability } from "foundry-observability";
import type { AclEngine, AclResourceResolver } from "foundry-acl";
import type { PolicyEngine, PolicySet } from "foundry-policy";
import type {
  BlockedResult,
  ChallengeRequiredResult,
  SecurityChallenge,
  SecurityFlowInterruption
} from "../security/security-types.js";

export type ActionName = string & {};
export type ActionTransactionMode = "required" | "optional" | "none";
export type ActionAclMode = "required" | "optional" | "none";

export interface ActionContext {
  action?: ActionName;
  flowId?: string;
  subjectKey?: string;
  actorId?: string;
  sessionId?: string;
  userId?: string;
  email?: string;
  ipAddress?: string;
  userAgent?: string;
  target?: { type: string; id?: string };
  request?: {
    method?: string;
    path?: string;
    route?: string;
  };
  metadata?: Record<string, unknown>;
}

export interface NormalizedActionContext extends ActionContext {
  action: ActionName;
  metadata: Record<string, unknown>;
  startedAt: Date;
}

export type ActionDecision =
  | { effect: "allow" }
  | {
      effect: "deny";
      reason: string;
      message?: string;
      retryAfterSeconds?: number;
    }
  | {
      effect: "challenge";
      challenge: SecurityChallenge;
      flowId: string;
      expiresAt: string;
    };

export type ActionInterruption = BlockedResult | ChallengeRequiredResult;

export interface ActionCheck {
  name: string;
  evaluate(context: NormalizedActionContext): Promise<ActionDecision> | ActionDecision;
}

export interface ActionTransactionManager {
  run<T>(work: () => Promise<T> | T): Promise<T>;
}

export interface ActionSecurityPort {
  interruptIfNeeded(action: string, input?: Record<string, unknown>): Promise<SecurityFlowInterruption | null>;
  consumeFlow(input: {
    flowId: string;
    action: string;
    subjectKey?: string;
    actorId?: string;
    sessionId?: string;
    userId?: string;
    email?: string;
    ipAddress?: string;
    userAgent?: string;
    target?: { type: string; id?: string };
    request?: {
      method?: string;
      path?: string;
      route?: string;
    };
    metadata?: Record<string, unknown>;
  }): Promise<unknown>;
}

export interface ActionHooks {
  beforeAction?(context: NormalizedActionContext): Promise<void> | void;
  afterAction?(context: NormalizedActionContext, result: unknown): Promise<void> | void;
  onDenied?(context: NormalizedActionContext, result: BlockedResult): Promise<void> | void;
  onChallenge?(context: NormalizedActionContext, result: ChallengeRequiredResult): Promise<void> | void;
  onCommitted?(context: NormalizedActionContext, result: unknown): Promise<void> | void;
  onError?(context: NormalizedActionContext, error: unknown): Promise<void> | void;
}

export interface ActionDefinition {
  name: ActionName;
  transaction?: ActionTransactionMode;
  transactionManager?: ActionTransactionManager;
  policies?: PolicySet;
  acl?: ActionAclMode;
  checks?: ActionCheck[];
  hooks?: ActionHooks;
  security?: boolean;
  consumeFlowOnSuccess?: boolean;
}

export interface ActionRunOptions {
  transaction?: ActionTransactionMode;
  transactionManager?: ActionTransactionManager;
  policies?: PolicySet;
  acl?: ActionAclMode;
  checks?: ActionCheck[];
  hooks?: ActionHooks;
  security?: boolean;
  consumeFlowOnSuccess?: boolean;
}

export interface ActionPipelineOptions {
  observability?: FoundryObservability;
  security?: ActionSecurityPort;
  policies?: PolicyEngine;
  acl?: ActionAclPipelinePort;
  transactionManager?: ActionTransactionManager;
  definitions?: ActionDefinition[];
  hooks?: ActionHooks;
}

export interface ActionAclPipelinePort {
  engine: AclEngine;
  resources?: AclResourceResolver;
}

export interface ActionRunner {
  register(definition: ActionDefinition): void;
  run<T>(
    action: ActionName,
    context: ActionContext,
    handler: () => Promise<T> | T,
    options?: ActionRunOptions
  ): Promise<T | ActionInterruption>;
}
