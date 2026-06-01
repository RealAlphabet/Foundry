import type { TotpSecretRepository } from "../repositories/index.js";
import type { EntityId } from "../types/index.js";
import { UnauthorizedError } from "./errors.js";
import type { EventBus } from "./event-bus.js";
import type { SecretCipher, TotpProvider } from "./ports.js";

export class TotpService {
  constructor(
    private readonly secrets: TotpSecretRepository,
    private readonly provider: TotpProvider,
    private readonly cipher: SecretCipher,
    private readonly events: EventBus
  ) {}

  async startSetup(userId: EntityId, label: string): Promise<{ otpauthUrl: string; secret: string }> {
    const generated = await this.provider.createSecret(label);
    await this.secrets.save(userId, await this.cipher.encrypt(generated.secret));
    await this.events.emit("totp.enabled", { userId }, { actorId: userId });
    return generated;
  }

  async verify(userId: EntityId, code: string): Promise<boolean> {
    const saved = await this.secrets.findByUserId(userId);
    if (!saved) {
      throw new UnauthorizedError("TOTP is not enabled");
    }

    const secret = await this.cipher.decrypt(saved.secretEncrypted);
    return this.provider.verify(secret, code);
  }

  async disable(userId: EntityId): Promise<void> {
    await this.secrets.delete(userId);
    await this.events.emit("totp.disabled", { userId }, { actorId: userId });
  }
}
