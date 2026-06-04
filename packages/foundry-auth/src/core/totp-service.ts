import type { SecretCipher } from "foundry-crypto";
import type { BackupCodeRepository, PasskeyRepository, TotpSecretRepository } from "./repositories.js";
import type { EntityId } from "./types.js";
import { UnauthorizedError } from "./errors.js";
import type { EventBus } from "./event-bus.js";
import type { TotpProvider } from "./ports.js";

export class TotpService {
  constructor(
    private readonly secrets: TotpSecretRepository,
    private readonly provider: TotpProvider,
    private readonly cipher: SecretCipher,
    private readonly events: EventBus,
    private readonly passkeys?: PasskeyRepository,
    private readonly backupCodes?: BackupCodeRepository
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
    if (this.passkeys && (await this.passkeys.countByUserId(userId)) > 0) {
      throw new UnauthorizedError("Remove passkeys before disabling TOTP");
    }

    if (this.backupCodes && (await this.backupCodes.countActiveByUserId(userId)) > 0) {
      throw new UnauthorizedError("Revoke backup codes before disabling TOTP");
    }

    await this.secrets.delete(userId);
    await this.events.emit("totp.disabled", { userId }, { actorId: userId });
  }

  async isEnabled(userId: EntityId): Promise<boolean> {
    return Boolean(await this.secrets.findByUserId(userId));
  }
}
