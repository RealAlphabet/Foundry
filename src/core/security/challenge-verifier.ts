import type { AuthFlow } from "./auth-flow.js";
import type { CaptchaProvider } from "./captcha.js";
import type { CompleteSecurityChallengeInput } from "./security-service.js";
import type { SecurityChallenge, SecurityContext } from "./security-types.js";

export interface ChallengeVerifier {
  type: SecurityChallenge["type"];
  verify(
    input: CompleteSecurityChallengeInput,
    flow: AuthFlow,
    context: SecurityContext
  ): Promise<boolean>;
}

export class ChallengeVerifierRegistry {
  private readonly verifiers = new Map<string, ChallengeVerifier>();

  constructor(verifiers: ChallengeVerifier[] = []) {
    for (const verifier of verifiers) {
      this.register(verifier);
    }
  }

  register(verifier: ChallengeVerifier): void {
    this.verifiers.set(verifier.type, verifier);
  }

  get(type: SecurityChallenge["type"]): ChallengeVerifier | null {
    return this.verifiers.get(type) ?? null;
  }
}

export class CaptchaChallengeVerifier implements ChallengeVerifier {
  readonly type = "captcha";
  private readonly providers = new Map<string, CaptchaProvider>();

  constructor(providers: CaptchaProvider[] = []) {
    for (const provider of providers) {
      this.registerProvider(provider);
    }
  }

  registerProvider(provider: CaptchaProvider): void {
    this.providers.set(provider.provider, provider);
  }

  async verify(
    input: CompleteSecurityChallengeInput,
    flow: AuthFlow,
    context: SecurityContext
  ): Promise<boolean> {
    const providerName =
      input.provider ??
      flow.challenges.find((challenge) => challenge.type === "captcha")?.provider;
    if (!providerName || !input.token) {
      return false;
    }

    const provider = this.providers.get(providerName);
    if (!provider) {
      return false;
    }

    return provider.verify(input.token, context);
  }
}
