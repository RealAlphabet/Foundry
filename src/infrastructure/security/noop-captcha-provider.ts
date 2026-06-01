import type {
  CaptchaProvider,
  CaptchaSecurityChallenge,
  SecurityContext
} from "../../core/security/index.js";

export class NoopCaptchaProvider implements CaptchaProvider {
  readonly provider = "noop";

  async createChallenge(_context: SecurityContext): Promise<CaptchaSecurityChallenge> {
    return {
      type: "captcha",
      provider: this.provider,
      payload: {
        development: true
      }
    };
  }

  async verify(_token: string, _context: SecurityContext): Promise<boolean> {
    return true;
  }
}
