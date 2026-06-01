import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthenticationService } from "../../core/services/index.js";
import { getRequestContext } from "../request-context.js";

const registerSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3),
  displayName: z.string().min(1),
  avatarUrl: z.string().url().optional(),
  password: z.string().min(8)
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export class AuthController {
  constructor(private readonly auth: AuthenticationService) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const body = registerSchema.parse(req.body);
    const result = await this.auth.register({
      ...body,
      context: getRequestContext(req)
    });
    res.status(201).json(result);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = loginSchema.parse(req.body);
    const result = await this.auth.login({
      ...body,
      context: getRequestContext(req)
    });
    res.json(result);
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const session = await this.auth.logout(req.session!.id);
    res.json({ session });
  };

  me = async (req: Request, res: Response): Promise<void> => {
    res.json({
      user: req.user,
      session: req.session
    });
  };
}
