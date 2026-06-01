import type { Request, Response } from "express";
import type { AuthenticationService } from "../../core/services/index.js";
import { getRouteParam } from "../request-context.js";

export class SessionController {
  constructor(private readonly auth: AuthenticationService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const sessions = await this.auth.listSessions(req.user!.id);
    res.json({ sessions });
  };

  revoke = async (req: Request, res: Response): Promise<void> => {
    const session = await this.auth.revokeSession(req.user!.id, getRouteParam(req, "id"));
    res.json({ session });
  };
}
