import type { Clock } from "../services/ports.js";
import { SystemClock } from "../services/ports.js";
import type { AuthFlow, AuthFlowManager } from "./auth-flow.js";
import { MemoryAuthFlowManager } from "./memory-auth-flow-manager.js";
import type { CaptchaProvider } from "./captcha.js";
import type {
  SecurityAction,
  SecurityContext,
  SecurityContextInput,
  SecurityDecision,
  SecurityFlowInterruption,
  SecurityChallenge
} from "./security-types.js";
import { SecurityPolicyRegistry } from "./security-policy-registry.js";

const DEFAULT_CHALLENGE_TTL_MS = 1000 * 60 * 5;

export interface CompleteSecurityChallengeInput extends SecurityContextInput {
  flowId: string;
  type: SecurityChallenge["type"];
  token?: string;
  provider?: string;
  name?: string;
}

export type CompleteSecurityChallengeResult =
  | { status: "completed"; flow: AuthFlow }
  | { status: "blocked"; reason: string; message?: string; retryAfterSeconds?: number };

export class SecurityService {
  private readonly captchaProviders = new Map<string, CaptchaProvider>();

  constructor(
    private readonly registry = new SecurityPolicyRegistry(),
    private readonly clock: Clock = new SystemClock(),
    private readonly challengeTtlMs = DEFAULT_CHALLENGE_TTL_MS,
    private readonly flowManager: AuthFlowManager = new MemoryAuthFlowManager(),
    captchaProviders: CaptchaProvider[] = []
  ) {
    for (const provider of captchaProviders) {
      this.registerCaptchaProvider(provider);
    }
  }

  registerCaptchaProvider(provider: CaptchaProvider): void {
    this.captchaProviders.set(provider.provider, provider);
  }

  async evaluate(
    action: SecurityAction,
    input: SecurityContextInput = {}
  ): Promise<SecurityDecision> {
    const context = await this.createContext(action, input);
    if (input.flowId && !context.flow) {
      return {
        effect: "deny",
        reason: "invalid_flow",
        message: "The authentication flow is invalid or expired"
      };
    }

    if (context.flow && context.flow.action !== action) {
      return {
        effect: "deny",
        reason: "invalid_flow_action",
        message: "The authentication flow does not match this action"
      };
    }

    if (
      context.flow &&
      context.subjectKey &&
      context.flow.subjectKey !== context.subjectKey
    ) {
      return {
        effect: "deny",
        reason: "invalid_flow_subject",
        message: "The authentication flow does not match this subject"
      };
    }

    for (const check of this.registry.get(action)) {
      const decision = await check.evaluate(context);
      if (decision.effect !== "allow") {
        return this.normalizeDecision(decision, context);
      }
    }

    return { effect: "allow" };
  }

  async interruptIfNeeded(
    action: SecurityAction,
    input: SecurityContextInput = {}
  ): Promise<SecurityFlowInterruption | null> {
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
      challenges: [decision.challenge],
      expiresAt: decision.expiresAt
    };
  }

  async completeChallenge(
    input: CompleteSecurityChallengeInput
  ): Promise<CompleteSecurityChallengeResult> {
    const flow = await this.flowManager.get(input.flowId, this.clock.now());
    if (!flow) {
      return {
        status: "blocked",
        reason: "invalid_flow",
        message: "The authentication flow is invalid or expired"
      };
    }

    const policyInterruption = await this.interruptIfNeeded(
      `auth.flow.complete:${input.type}`,
      {
        ...input,
        subjectKey: flow.subjectKey,
        metadata: {
          ...input.metadata,
          flowAction: flow.action
        }
      }
    );
    if (policyInterruption?.status === "blocked") {
      return policyInterruption;
    }

    const challenge = flow.challenges.find(
      (candidate) =>
        candidate.type === input.type &&
        (!("provider" in candidate) || candidate.provider === input.provider) &&
        (!("name" in candidate) || candidate.name === input.name)
    );
    if (!challenge) {
      await this.flowManager.recordFailedAttempt(flow.id, this.clock.now());
      return {
        status: "blocked",
        reason: "challenge_not_found",
        message: "Challenge was not found on this flow"
      };
    }

    const verified = await this.verifyChallenge(input, flow);
    if (!verified) {
      const updated = await this.flowManager.recordFailedAttempt(flow.id, this.clock.now());
      return {
        status: "blocked",
        reason: updated ? "challenge_failed" : "flow_attempts_exceeded",
        message: "Challenge verification failed"
      };
    }

    const completed = await this.flowManager.completeChallenge({
      flowId: flow.id,
      challenge: {
        type: input.type,
        provider: input.provider,
        name: input.name,
        completedAt: this.clock.now().toISOString()
      }
    });

    return {
      status: "completed",
      flow: completed
    };
  }

  private async createContext(
    action: SecurityAction,
    input: SecurityContextInput
  ): Promise<SecurityContext> {
    const flow = input.flowId
      ? await this.flowManager.get(input.flowId, this.clock.now())
      : null;

    return {
      action,
      flowId: input.flowId,
      subjectKey: input.subjectKey ?? this.createSubjectKey(action, input),
      actorId: input.actorId,
      sessionId: input.sessionId,
      userId: input.userId,
      email: input.email?.toLowerCase(),
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
      flow: flow ?? undefined,
      completedChallenges: flow?.completedChallenges ?? [],
      metadata: input.metadata ?? {},
      now: this.clock.now()
    };
  }

  private async normalizeDecision(
    decision: SecurityDecision,
    context: SecurityContext
  ): Promise<SecurityDecision> {
    if (decision.effect !== "challenge") {
      return decision;
    }

    const expiresAt =
      decision.expiresAt ??
      new Date(this.clock.now().getTime() + this.challengeTtlMs).toISOString();
    const flow = await this.flowManager.create({
      action: context.action,
      subjectKey: context.subjectKey ?? this.createSubjectKey(context.action, context),
      challenges: [decision.challenge],
      context,
      expiresAt
    });

    return {
      ...decision,
      flowId: flow.id,
      expiresAt: flow.expiresAt
    };
  }

  private async verifyChallenge(
    input: CompleteSecurityChallengeInput,
    flow: AuthFlow
  ): Promise<boolean> {
    if (input.type !== "captcha") {
      return Boolean(input.token);
    }

    const providerName =
      input.provider ??
      flow.challenges.find((challenge) => challenge.type === "captcha")?.provider;
    if (!providerName || !input.token) {
      return false;
    }

    const provider = this.captchaProviders.get(providerName);
    if (!provider) {
      return false;
    }

    return provider.verify(input.token, {
      action: `auth.flow.complete:${input.type}`,
      flowId: flow.id,
      subjectKey: flow.subjectKey,
      flow,
      completedChallenges: flow.completedChallenges,
      actorId: input.actorId,
      sessionId: input.sessionId,
      userId: input.userId,
      email: input.email,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      metadata: input.metadata ?? {},
      now: this.clock.now()
    });
  }

  private createSubjectKey(action: SecurityAction, input: SecurityContextInput): string {
    if (input.subjectKey) return input.subjectKey;
    if (input.userId) return `${action}:user:${input.userId}`;
    if (input.actorId) return `${action}:actor:${input.actorId}`;
    if (input.email) return `${action}:email:${input.email.toLowerCase()}`;
    if (input.ipAddress) return `${action}:ip:${input.ipAddress}`;
    return `${action}:anonymous`;
  }
}
