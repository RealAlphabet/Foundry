import { randomBytes } from "node:crypto";
import type { BackupCodeRepository, TotpSecretRepository } from "../repositories/index.js";
import type { BackupCodeMetadata, EntityId } from "../types/index.js";
import { UnauthorizedError } from "./errors.js";
import type { EventBus } from "./event-bus.js";
import type { TokenService } from "./ports.js";

export interface RegenerateBackupCodesResult {
  codes: string[];
  metadata: BackupCodeMetadata;
}

export class BackupCodeService {
  constructor(
    private readonly backupCodes: BackupCodeRepository,
    private readonly totpSecrets: TotpSecretRepository,
    private readonly tokens: TokenService,
    private readonly events: EventBus,
    private readonly codeCount = 10
  ) {}

  metadata(userId: EntityId): Promise<BackupCodeMetadata> {
    return this.backupCodes.getMetadata(userId);
  }

  async regenerate(userId: EntityId): Promise<RegenerateBackupCodesResult> {
    const totp = await this.totpSecrets.findByUserId(userId);
    if (!totp) {
      throw new UnauthorizedError("TOTP must be enabled before backup codes can be generated");
    }

    const codes = Array.from({ length: this.codeCount }, () => generateBackupCode());
    await this.backupCodes.replaceForUser(
      userId,
      await Promise.all(
        codes.map(async (code) => ({
          userId,
          codeHash: await this.tokens.hash(normalizeBackupCode(code))
        }))
      )
    );
    await this.events.emit("backup_codes.regenerated", { count: codes.length }, { actorId: userId });

    return {
      codes,
      metadata: await this.backupCodes.getMetadata(userId)
    };
  }

  async verifyAndConsume(code: string): Promise<EntityId | null> {
    const codeHash = await this.tokens.hash(normalizeBackupCode(code));
    const found = await this.backupCodes.findActiveByHash(codeHash);
    if (!found) {
      return null;
    }

    await this.backupCodes.consume(found.id);
    await this.events.emit("backup_code.used", { backupCodeId: found.id }, { actorId: found.userId });
    return found.userId;
  }

  countActive(userId: EntityId): Promise<number> {
    return this.backupCodes.countActiveByUserId(userId);
  }

  revokeAll(userId: EntityId): Promise<void> {
    return this.backupCodes.revokeAllForUser(userId);
  }
}

function generateBackupCode(): string {
  const value = randomBytes(8).toString("hex").toUpperCase();
  return `${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}`;
}

function normalizeBackupCode(code: string): string {
  return code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}
