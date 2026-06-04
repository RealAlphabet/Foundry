import type { Clock } from "./ports.js";
import { SystemClock } from "./ports.js";
import type { SecurityFlow } from "./security-types.js";
import type { CaptchaProvider } from "./captcha.js";
import { FlowCoordinator } from "./flow-coordinator.js";
import type { ChallengeVerifier, ChallengeVerifierRegistry } from "./challenge-verifier.js";
import type {
  SecurityAction,
  SecurityContext,
  SecurityContextInput,
  SecurityDecision,
  SecurityFlowInterruption,
  SecurityChallenge,
  SecurityFlowManager
} from "./security-types.js";
import { SecurityPolicyRegistry } from "./security-policy-registry.js";

const DEFAULT_CHALLENGE_TTL_MS = 1000 * 60 * 5;

export interface CompleteSecurityChallengeInput extends SecurityContextInput {
  flowId: string;
  type: SecurityChallenge["type"];
  token?: string;
  provider?: string;
  name?: string;
  payload?: unknown;
}

export type CompleteSecurityChallengeResult =
  | { status: "completed"; flow: SecurityFlow }
  | { status: "blocked"; reason: string; message?: string; retryAfterSeconds?: number };

export interface ConsumeSecurityFlowInput extends SecurityContextInput {
  flowId: string;
  action: SecurityAction;
}

export type ChallengeEvaluationMode = "first_required" | "collect_challenges";

export interface SecurityServiceOptions {
  challengeMode?: ChallengeEvaluationMode;
}

export class SecurityService {
  private readonly flowCoordinator: FlowCoordinator;
  private readonly challengeMode: ChallengeEvaluationMode;

  constructor(
    private readonly registry = new SecurityPolicyRegistry(),
    private readonly clock: Clock = new SystemClock(),
    private readonly challengeTtlMs = DEFAULT_CHALLENGE_TTL_MS,
    flowManager?: SecurityFlowManager,
    captchaProviders: CaptchaProvider[] = [],
    challengeVerifiers?: ChallengeVerifier[] | ChallengeVerifierRegistry,
    options: SecurityServiceOptions = {}
  ) {
    this.challengeMode = options.challengeMode ?? "first_required";
    this.flowCoordinator = new FlowCoordinator({
      flowManager,
      captchaProviders,
      clock,
      challengeTtlMs,
      ...(Array.isArray(challengeVerifiers)
        ? { additionalChallengeVerifiers: challengeVerifiers }
        : { challengeVerifiers })
    });
  }

  registerCaptchaProvider(provider: CaptchaProvider): void {
    this.flowCoordinator.registerCaptchaProvider(provider);
  }

  async evaluate(action: SecurityAction, input: SecurityContextInput = {}): Promise<SecurityDecision> {
    const context = await this.createContext(action, input);
    const flowGuard = this.validateFlowContext(action, input, context);
    if (flowGuard) return flowGuard;

    const collected: SecurityChallenge[] = [];

    for (const check of this.registry.get(action)) {
      const decision = await check.evaluate(context);
      if (decision.effect === "allow") continue;
      if (decision.effect === "deny") return decision;

      const challenges = challengesFromDecision(decision);
      if (this.challengeMode === "collect_challenges") {
        collected.push(...challenges);
        continue;
      }
      return this.normalizeDecision({ ...decision, challenges }, context);
    }

    if (collected.length > 0) {
      return this.normalizeDecision({ effect: "challenge", challenges: collected }, context);
    }

    return { effect: "allow" };
  }

  async interruptIfNeeded(action: SecurityAction, input: SecurityContextInput = {}): Promise<SecurityFlowInterruption | null> {
    const decision = await this.evaluate(action, input);

    if (decision.effect === "allow") {
      return null;
    }

    if (decision.effect === "deny") {
      return {
        status: "blocked",
        reason: decision.reason,
        message: decision.message,
        retryAfterSeconds: decision.retryAfterSeconds
      };
    }

    if (!decision.flowId || !decision.expiresAt) {
      return {
        status: "blocked",
        reason: "invalid_challenge_flow",
        message: "Security challenge did not create a valid flow"
      };
    }

    return {
      status: "challenge_required",
      flowId: decision.flowId,
      challenges: challengesFromDecision(decision),
      expiresAt: decision.expiresAt
    };
  }

  async completeChallenge(input: CompleteSecurityChallengeInput): Promise<CompleteSecurityChallengeResult> {
    const flow = await this.flowCoordinator.getFlow(input.flowId);
    if (!flow) {
      return {
        status: "blocked",
        reason: "invalid_flow",
        message: "The authentication flow is invalid or expired"
      };
    }

    const completionAction: SecurityAction = `auth.flow.complete:${input.type}`;
    const completionContext = await this.createContext(completionAction, {
      ...input,
      subjectKey: flow.subjectKey,
      metadata: {
        ...input.metadata,
        flowAction: flow.action
      }
    });

    const policyInterruption = await this.interruptIfNeeded(completionAction, {
      ...input,
      subjectKey: flow.subjectKey,
      metadata: {
        ...input.metadata,
        flowAction: flow.action
      }
    });
    if (policyInterruption?.status === "blocked") {
      return policyInterruption;
    }

    return this.flowCoordinator.completeChallenge(input, flow, completionContext);
  }

  async consumeFlow(input: ConsumeSecurityFlowInput): Promise<SecurityFlow | null> {
    const context = await this.createContext(input.action, input);
    return this.flowCoordinator.consumeFlow(input, context);
  }

  private validateFlowContext(
    action: SecurityAction,
    input: SecurityContextInput,
    context: SecurityContext
  ): SecurityDecision | null {
    if (input.flowId && !context.flow) {
      return {
        effect: "deny",
        reason: "invalid_flow",
        message: "The authentication flow is invalid or expired"
      };
    }

    if (context.flow && context.flow.action !== action && !action.startsWith("auth.flow.complete")) {
      return {
        effect: "deny",
        reason: "invalid_flow_action",
        message: "The authentication flow does not match this action"
      };
    }

    if (context.flow && context.subjectKey && context.flow.subjectKey !== context.subjectKey) {
      return {
        effect: "deny",
        reason: "invalid_flow_subject",
        message: "The authentication flow does not match this subject"
      };
    }

    return null;
  }

  private async createContext(action: SecurityAction, input: SecurityContextInput): Promise<SecurityContext> {
    const metadata = input.metadata ?? {};
    const metadataUserId = typeof metadata.userId === "string" ? metadata.userId : undefined;
    const metadataSessionId = typeof metadata.sessionId === "string" ? metadata.sessionId : undefined;
    const metadataEmail = typeof metadata.email === "string" ? metadata.email : undefined;
    const subjectUserId = input.subject?.type === "user" ? input.subject.id : undefined;
    const actorUserId = input.actor?.type === "user" ? input.actor.id : undefined;
    const flow = input.flowId ? await this.flowCoordinator.getFlow(input.flowId) : null;

    return {
      action,
      flowId: input.flowId,
      subjectKey: input.subjectKey ?? this.createSubjectKey(action, input),
      subject: input.subject,
      actor: input.actor,
      actorId: input.actorId ?? input.actor?.id,
      sessionId: input.sessionId ?? metadataSessionId,
      userId: input.userId ?? subjectUserId ?? actorUserId ?? metadataUserId,
      email: (input.email ?? metadataEmail)?.toLowerCase(),
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      target: input.target,
      request: input.request,
      flow: flow ?? undefined,
      completedChallenges: flow?.completedChallenges ?? [],
      metadata,
      now: this.clock.now()
    };
  }

  private async normalizeDecision(decision: SecurityDecision, context: SecurityContext): Promise<SecurityDecision> {
    if (decision.effect !== "challenge") {
      return decision;
    }

    const challenges = challengesFromDecision(decision);
    const expiresAt = decision.expiresAt ?? new Date(this.clock.now().getTime() + this.challengeTtlMs).toISOString();
    if (decision.flowId && decision.expiresAt) {
      return { ...decision, challenges };
    }

    const flow = await this.flowCoordinator.startChallengeFlow(context.action, context, challenges, expiresAt);

    return {
      ...decision,
      challenges,
      flowId: flow.id,
      expiresAt: flow.expiresAt
    };
  }

  private createSubjectKey(action: SecurityAction, input: SecurityContextInput): string {
    if (input.subjectKey) return input.subjectKey;
    if (input.subject) return `${input.subject.type}:${input.subject.id}`;
    if (input.actor) return `${input.actor.type}:${input.actor.id}`;
    if (input.userId) return `user:${input.userId}`;
    if (input.actorId) return `${action}:actor:${input.actorId}`;
    const metadata = input.metadata ?? {};
    const metadataEmail = typeof metadata.email === "string" ? metadata.email : undefined;
    if (input.email ?? metadataEmail) return `${action}:email:${(input.email ?? metadataEmail)!.toLowerCase()}`;
    if (input.ipAddress) return `${action}:ip:${input.ipAddress}`;
    return `${action}:anonymous`;
  }
}

export function challengesFromDecision(decision: Extract<SecurityDecision, { effect: "challenge" }>): SecurityChallenge[] {
  return decision.challenges ?? (decision.challenge ? [decision.challenge] : []);
}
