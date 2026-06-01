import type { AuthFlow } from "./auth-flow.js";
import type { BackupCodeService, PasskeyService, TotpService } from "../services/index.js";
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

export class TotpChallengeVerifier implements ChallengeVerifier {
  readonly type = "totp";

  constructor(private readonly totp: TotpService) {}

  async verify(input: CompleteSecurityChallengeInput, flow: AuthFlow): Promise<boolean> {
    const userId = input.userId ?? flow.context.userId ?? flow.context.actorId;
    if (!userId || !input.token) return false;
    return this.totp.verify(userId, input.token);
  }
}

export class BackupCodeChallengeVerifier implements ChallengeVerifier {
  readonly type = "backup_code";

  constructor(private readonly backupCodes: BackupCodeService) {}

  async verify(input: CompleteSecurityChallengeInput, flow: AuthFlow): Promise<boolean> {
    if (!input.token) return false;
    const userId = input.userId ?? flow.context.userId ?? flow.context.actorId;
    const consumedUserId = await this.backupCodes.verifyAndConsume(input.token);
    return Boolean(consumedUserId && (!userId || consumedUserId === userId));
  }
}

export class PasskeyChallengeVerifier implements ChallengeVerifier {
  readonly type = "passkey";

  constructor(private readonly passkeys: PasskeyService) {}

  async verify(input: CompleteSecurityChallengeInput, flow: AuthFlow): Promise<boolean> {
    const payload = input.payload as { credentialId?: string } | undefined;
    if (!payload?.credentialId) return false;
    const challenge = flow.challenges.find((candidate) => candidate.type === "passkey");
    const expectedChallenge =
      challenge && "payload" in challenge
        ? (challenge.payload as { challenge?: string } | undefined)?.challenge
        : undefined;
    const userId = await this.passkeys.verifyAssertion({
      credentialId: payload.credentialId,
      payload,
      expectedChallenge,
      flowId: flow.id
    });
    const expectedUserId = input.userId ?? flow.context.userId ?? flow.context.actorId;
    return Boolean(userId && (!expectedUserId || userId === expectedUserId));
  }
}
