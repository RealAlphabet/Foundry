export {
  CaptchaChallengeVerifier,
  ChallengeVerifierRegistry,
  type ChallengeVerifier
} from "foundry-security";

import type {
  AuthFlow,
  ChallengeVerifier as SecurityChallengeVerifier,
  CompleteSecurityChallengeInput,
  SecurityContext
} from "foundry-security";
import type { BackupCodeService, PasskeyService, TotpService } from "../core/index.js";

export class TotpChallengeVerifier implements SecurityChallengeVerifier {
  readonly type = "totp";

  constructor(private readonly totp: TotpService) {}

  async verify(input: CompleteSecurityChallengeInput, flow: AuthFlow): Promise<boolean> {
    const userId = input.userId ?? flow.context.userId ?? flow.context.actorId;
    if (!userId || !input.token) return false;
    return this.totp.verify(userId, input.token);
  }
}

export class BackupCodeChallengeVerifier implements SecurityChallengeVerifier {
  readonly type = "backup_code";

  constructor(private readonly backupCodes: BackupCodeService) {}

  async verify(input: CompleteSecurityChallengeInput, flow: AuthFlow): Promise<boolean> {
    if (!input.token) return false;
    const userId = input.userId ?? flow.context.userId ?? flow.context.actorId;
    const consumedUserId = await this.backupCodes.verifyAndConsume(input.token);
    return Boolean(consumedUserId && (!userId || consumedUserId === userId));
  }
}

export class PasskeyChallengeVerifier implements SecurityChallengeVerifier {
  readonly type = "passkey";

  constructor(private readonly passkeys: PasskeyService) {}

  async verify(input: CompleteSecurityChallengeInput, flow: AuthFlow, _context: SecurityContext): Promise<boolean> {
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
