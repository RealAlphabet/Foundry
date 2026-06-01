import type { Request, Response } from "express";
import { z } from "zod";
import type { TotpService } from "../../core/services/index.js";

const verifySchema = z.object({
  code: z.string().min(6)
});

export class TotpController {
  constructor(private readonly totp: TotpService) {}

  setup = async (req: Request, res: Response): Promise<void> => {
    const label = req.user!.email;
    const setup = await this.totp.startSetup(req.user!.id, label);
    res.status(201).json(setup);
  };

  verify = async (req: Request, res: Response): Promise<void> => {
    const body = verifySchema.parse(req.body);
    const valid = await this.totp.verify(req.user!.id, body.code);
    res.json({ valid });
  };

  disable = async (req: Request, res: Response): Promise<void> => {
    await this.totp.disable(req.user!.id);
    res.status(204).end();
  };
}
