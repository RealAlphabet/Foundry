export interface SubjectReference {
  type: string;
  id: string;
}

export interface PolicyTarget {
  type: string;
  id?: string;
  value?: unknown;
}

export interface PolicyRequestContext {
  method?: string;
  path?: string;
  route?: string;
}

export interface PolicyContext<TRepositories = unknown, TMetadata extends Record<string, unknown> = Record<string, unknown>> {
  action: string;
  subject?: SubjectReference;
  actor?: SubjectReference;
  subjectKey?: string;
  actorId?: string;
  userId?: string;
  target?: PolicyTarget;
  request?: PolicyRequestContext;
  repositories?: TRepositories;
  now: Date;
  metadata: TMetadata;
}

export interface PolicyChallenge {
  type: string;
  name?: string;
  provider?: string;
  payload?: Record<string, unknown>;
}

export type PolicyDecision =
  | { effect: "allow"; metadata?: Record<string, unknown> }
  | {
      effect: "deny";
      reason: string;
      message?: string;
      publicMessage?: string;
      retryAfterSeconds?: number;
      metadata?: Record<string, unknown>;
    }
  | {
      effect: "challenge";
      challenge?: PolicyChallenge;
      challenges?: PolicyChallenge[];
      flowId: string;
      expiresAt: string;
      metadata?: Record<string, unknown>;
    };

export type PolicyRefMode = "required" | "advisory";
export type PolicySetMode = "all" | "any";

export interface PolicyRef<TConfig = unknown> {
  name: string;
  config?: TConfig;
  mode?: PolicyRefMode;
}

export interface PolicySet {
  mode?: PolicySetMode;
  refs: PolicyRef[];
}

export interface PolicyDefinition<TContext extends PolicyContext = PolicyContext, TConfig = unknown> {
  name: string;
  description?: string;
  validateConfig?: (config: unknown) => TConfig;
  evaluate: (context: TContext, config: TConfig) => Promise<PolicyDecision> | PolicyDecision;
}

export interface PolicyEvaluation {
  ref: PolicyRef;
  decision: PolicyDecision;
}

export type PolicyEvaluationResult =
  | { allowed: true; evaluations: PolicyEvaluation[] }
  | {
      allowed: false;
      policyName: string;
      reason: string;
      message?: string;
      publicMessage?: string;
      retryAfterSeconds?: number;
      evaluations: PolicyEvaluation[];
    }
  | {
      challenge: true;
      policyName: string;
      challengeDefinition?: PolicyChallenge;
      challengeDefinitions: PolicyChallenge[];
      flowId: string;
      expiresAt: string;
      evaluations: PolicyEvaluation[];
    };

export interface PolicyEngine<TContext extends PolicyContext = PolicyContext> {
  evaluate(set: PolicySet | undefined, context: TContext): Promise<PolicyEvaluationResult>;
}
