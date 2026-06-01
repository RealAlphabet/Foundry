import type { AuthFlow, AuthFlowManager } from "./auth-flow.js";
import type { SecurityCheck, SecurityContext, SecurityDecision } from "./security-types.js";

export type FlowOverflowStrategy =
  | "allow"
  | "deny"
  | "cancel_oldest"
  | "reuse_oldest"
  | "reuse_latest";

export interface FlowConcurrencyCheckOptions {
  name?: string;
  flowManager: AuthFlowManager;
  maxActive: number;
  scope?: (context: SecurityContext) => string;
  onOverflow: FlowOverflowStrategy;
  reason?: string;
  message?: string;
}

export class FlowConcurrencyCheck implements SecurityCheck {
  readonly name: string;

  constructor(private readonly options: FlowConcurrencyCheckOptions) {
    this.name = options.name ?? "flow_concurrency";
  }

  async evaluate(context: SecurityContext): Promise<SecurityDecision> {
    const subjectKey = this.options.scope?.(context) ?? context.subjectKey;
    if (!subjectKey) {
      return { effect: "allow" };
    }

    const active = await this.options.flowManager.listActive(
      context.action,
      subjectKey,
      context.now
    );

    if (active.length < this.options.maxActive) {
      return { effect: "allow" };
    }

    switch (this.options.onOverflow) {
      case "allow":
        return { effect: "allow" };
      case "deny":
        return {
          effect: "deny",
          reason: this.options.reason ?? "flow_limit_exceeded",
          message: this.options.message ?? "Too many active authentication flows"
        };
      case "cancel_oldest":
        await this.cancelOldest(active, active.length - this.options.maxActive + 1);
        return { effect: "allow" };
      case "reuse_oldest":
        return this.reuse(active[0]);
      case "reuse_latest":
        return this.reuse(active[active.length - 1]);
    }
  }

  private async cancelOldest(active: AuthFlow[], count: number): Promise<void> {
    for (const flow of active.slice(0, Math.max(0, count))) {
      await this.options.flowManager.cancel(flow.id);
    }
  }

  private reuse(flow: AuthFlow | undefined): SecurityDecision {
    const challenge = flow?.challenges[0];
    if (!flow || !challenge) {
      return { effect: "allow" };
    }

    return {
      effect: "challenge",
      challenge,
      flowId: flow.id,
      expiresAt: flow.expiresAt
    };
  }
}
