import type { Clock } from "./ports.js";
import { SystemClock } from "./ports.js";
import {
  CaptchaChallengeVerifier,
  ChallengeVerifierRegistry,
  type ChallengeVerifier
} from "./challenge-verifier.js";
import { MemorySecurityFlowManager } from "./memory-security-flow-manager.js";
import type { CaptchaProvider } from "./captcha.js";
import type {
  CompleteSecurityChallengeInput,
  CompleteSecurityChallengeResult,
  ConsumeSecurityFlowInput
} from "./security-service.js";
import type { SecurityAction, SecurityChallenge, SecurityContext, SecurityFlow, SecurityFlowManager } from "./security-types.js";

export interface FlowCoordinatorOptions {
  flowManager?: SecurityFlowManager;
  challengeVerifiers?: ChallengeVerifierRegistry;
  additionalChallengeVerifiers?: ChallengeVerifier[];
  captchaProviders?: CaptchaProvider[];
  clock?: Clock;
  challengeTtlMs?: number;
}

const DEFAULT_CHALLENGE_TTL_MS = 1000 * 60 * 5;

export class FlowCoordinator {
  readonly flowManager: SecurityFlowManager;
  private readonly challengeVerifiers: ChallengeVerifierRegistry;
  private readonly clock: Clock;
  private readonly challengeTtlMs: number;

  constructor(options: FlowCoordinatorOptions = {}) {
    this.flowManager = options.flowManager ?? new MemorySecurityFlowManager();
    this.clock = options.clock ?? new SystemClock();
    this.challengeTtlMs = options.challengeTtlMs ?? DEFAULT_CHALLENGE_TTL_MS;
    this.challengeVerifiers =
      options.challengeVerifiers ??
      new ChallengeVerifierRegistry([
        new CaptchaChallengeVerifier(options.captchaProviders ?? []),
        ...(options.additionalChallengeVerifiers ?? [])
      ]);
  }

  registerCaptchaProvider(provider: CaptchaProvider): void {
    const verifier = this.challengeVerifiers.get("captcha");
    if (verifier instanceof CaptchaChallengeVerifier) {
      verifier.registerProvider(provider);
      return;
    }

    this.challengeVerifiers.register(new CaptchaChallengeVerifier([provider]));
  }

  getFlow(flowId: string): Promise<SecurityFlow | null> {
    return this.flowManager.get(flowId, this.clock.now());
  }

  async startChallengeFlow(
    action: SecurityAction,
    context: SecurityContext,
    challenges: SecurityChallenge | SecurityChallenge[],
    expiresAt?: string
  ): Promise<SecurityFlow> {
    const normalized = Array.isArray(challenges) ? challenges : [challenges];
    return this.flowManager.create({
      action,
      subjectKey: context.subjectKey ?? `${action}:anonymous`,
      challenges: normalized,
      context,
      expiresAt: expiresAt ?? new Date(this.clock.now().getTime() + this.challengeTtlMs).toISOString()
    });
  }

  async completeChallenge(
    input: CompleteSecurityChallengeInput,
    flow: SecurityFlow,
    context: SecurityContext
  ): Promise<CompleteSecurityChallengeResult> {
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

    const verifier = this.challengeVerifiers.get(input.type);
    const verified = verifier ? await verifier.verify(input, flow, context) : Boolean(input.token);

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

  async consumeFlow(input: ConsumeSecurityFlowInput, context: SecurityContext): Promise<SecurityFlow | null> {
    if (!context.flow || context.flow.action !== input.action) {
      return null;
    }

    if (context.subjectKey && context.flow.subjectKey !== context.subjectKey) {
      return null;
    }

    return this.flowManager.consume(input.flowId, this.clock.now());
  }
}
