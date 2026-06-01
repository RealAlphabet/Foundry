import type { CaptchaSecurityChallenge, SecurityCheck, SecurityContext, SecurityDecision } from "./security-types.js";

export type CaptchaCheckMode = "allow" | "challenge" | "deny";

export interface CaptchaProvider {
  provider: string;
  createChallenge(context: SecurityContext): Promise<CaptchaSecurityChallenge>;
  verify(token: string, context: SecurityContext): Promise<boolean>;
}

export interface CaptchaCheckOptions {
  name?: string;
  provider: CaptchaProvider;
  shouldChallenge?: (context: SecurityContext) => Promise<CaptchaCheckMode> | CaptchaCheckMode;
  denyReason?: string;
  denyMessage?: string;
}

export class CaptchaCheck implements SecurityCheck {
  readonly name: string;

  constructor(private readonly options: CaptchaCheckOptions) {
    this.name = options.name ?? "captcha";
  }

  async evaluate(context: SecurityContext): Promise<SecurityDecision> {
    if (
      context.completedChallenges.some(
        (challenge) => challenge.type === "captcha" && challenge.provider === this.options.provider.provider
      )
    ) {
      return { effect: "allow" };
    }

    const mode = this.options.shouldChallenge
      ? await this.options.shouldChallenge(context)
      : "challenge";

    if (mode === "allow") {
      return { effect: "allow" };
    }

    if (mode === "deny") {
      return {
        effect: "deny",
        reason: this.options.denyReason ?? "captcha_denied",
        message: this.options.denyMessage ?? "Captcha challenge denied"
      };
    }

    return {
      effect: "challenge",
      challenge: await this.options.provider.createChallenge(context)
    };
  }
}
