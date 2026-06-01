import type {
  CaptchaProvider,
  CaptchaSecurityChallenge,
  SecurityContext
} from "../../core/security/index.js";

export interface TurnstileCaptchaProviderOptions {
  siteKey: string;
  secretKey: string;
  verifyUrl?: string;
}

type TurnstileVerifyResponse = {
  success: boolean;
};

export class TurnstileCaptchaProvider implements CaptchaProvider {
  readonly provider = "turnstile";
  private readonly verifyUrl: string;

  constructor(private readonly options: TurnstileCaptchaProviderOptions) {
    this.verifyUrl =
      options.verifyUrl ?? "https://challenges.cloudflare.com/turnstile/v0/siteverify";
  }

  async createChallenge(_context: SecurityContext): Promise<CaptchaSecurityChallenge> {
    return {
      type: "captcha",
      provider: this.provider,
      siteKey: this.options.siteKey
    };
  }

  async verify(token: string, context: SecurityContext): Promise<boolean> {
    const body = new URLSearchParams({
      secret: this.options.secretKey,
      response: token
    });

    if (context.ipAddress) {
      body.set("remoteip", context.ipAddress);
    }

    const response = await fetch(this.verifyUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body
    });

    if (!response.ok) {
      return false;
    }

    const result = (await response.json()) as TurnstileVerifyResponse;
    return result.success;
  }
}
