import type { PasskeyRepository, TotpSecretRepository } from "../repositories/index.js";
import type { EntityId, Passkey, PublicPasskey } from "../types/index.js";
import { toPublicPasskey } from "../types/index.js";
import { UnauthorizedError } from "./errors.js";
import type { EventBus } from "./event-bus.js";

export interface RegisterPasskeyInput {
  userId: EntityId;
  credentialId: string;
  name: string;
  publicKey: string;
  counter?: number;
  transports?: string[];
}

export interface PasskeyAssertion {
  credentialId: string;
  payload: unknown;
  expectedChallenge?: string;
  flowId?: string;
}

export interface PasskeyAssertionVerifier {
  verify(assertion: PasskeyAssertion, passkey: Passkey): Promise<{ verified: boolean; counter?: number }>;
}

export class PasskeyService {
  constructor(
    private readonly passkeys: PasskeyRepository,
    private readonly totpSecrets: TotpSecretRepository,
    private readonly events: EventBus,
    private readonly assertionVerifier?: PasskeyAssertionVerifier
  ) {}

  async register(input: RegisterPasskeyInput): Promise<PublicPasskey> {
    const totp = await this.totpSecrets.findByUserId(input.userId);
    if (!totp) {
      throw new UnauthorizedError("TOTP must be enabled before adding a passkey");
    }

    const passkey = await this.passkeys.create(input);
    await this.events.emit("passkey.created", { passkeyId: passkey.id }, { actorId: input.userId });
    return toPublicPasskey(passkey);
  }

  async list(userId: EntityId): Promise<PublicPasskey[]> {
    return (await this.passkeys.listByUserId(userId)).map(toPublicPasskey);
  }

  async delete(userId: EntityId, id: EntityId): Promise<void> {
    await this.passkeys.delete(userId, id);
    await this.events.emit("passkey.deleted", { passkeyId: id }, { actorId: userId });
  }

  count(userId: EntityId): Promise<number> {
    return this.passkeys.countByUserId(userId);
  }

  async verifyAssertion(assertion: PasskeyAssertion): Promise<EntityId | null> {
    const passkey = await this.passkeys.findByCredentialId(assertion.credentialId);
    if (!passkey || !this.assertionVerifier) {
      return null;
    }

    const result = await this.assertionVerifier.verify(assertion, passkey);
    if (!result.verified) {
      return null;
    }

    if (result.counter !== undefined) {
      await this.passkeys.updateCounter(passkey.id, result.counter);
    }

    return passkey.userId;
  }
}
