import type { Request, Response } from "express";
import { z } from "zod";
import type {
  BackupCodeService,
  PasskeyService,
  TotpService
} from "../../core/services/index.js";
import { getRouteParam } from "../request-context.js";

const registerPasskeySchema = z.object({
  credentialId: z.string().min(1),
  name: z.string().min(1),
  publicKey: z.string().min(1),
  counter: z.number().int().nonnegative().optional(),
  transports: z.array(z.string()).optional()
});

export class SecurityController {
  constructor(
    private readonly totp: TotpService,
    private readonly backupCodes: BackupCodeService,
    private readonly passkeys: PasskeyService
  ) {}

  totpStatus = async (req: Request, res: Response): Promise<void> => {
    res.json({
      enabled: await this.totp.isEnabled(req.user!.id)
    });
  };

  backupCodeMetadata = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.backupCodes.metadata(req.user!.id));
  };

  regenerateBackupCodes = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.backupCodes.regenerate(req.user!.id));
  };

  listPasskeys = async (req: Request, res: Response): Promise<void> => {
    res.json({
      passkeys: await this.passkeys.list(req.user!.id)
    });
  };

  registerPasskey = async (req: Request, res: Response): Promise<void> => {
    const body = registerPasskeySchema.parse(req.body);
    const passkey = await this.passkeys.register({
      userId: req.user!.id,
      ...body
    });
    res.status(201).json({ passkey });
  };

  deletePasskey = async (req: Request, res: Response): Promise<void> => {
    await this.passkeys.delete(req.user!.id, getRouteParam(req, "id"));
    res.status(204).end();
  };
}
