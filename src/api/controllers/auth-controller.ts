import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthenticationService, AuthFlowResult } from "../../core/services/index.js";
import { getRequestContext, getRouteParam } from "../request-context.js";

const registerSchema = z.object({
  email: z.string().email(),
  username: z.string().min(3),
  displayName: z.string().min(1),
  avatarUrl: z.string().url().optional(),
  password: z.string().min(1),
  flowId: z.string().uuid().optional()
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  flowId: z.string().uuid().optional()
});

const completeChallengeSchema = z.object({
  type: z.enum(["captcha", "totp", "backup_code", "passkey", "custom"]),
  token: z.string().min(1).optional(),
  provider: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  payload: z.unknown().optional()
});

export class AuthController {
  constructor(private readonly auth: AuthenticationService) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const body = registerSchema.parse(req.body);
    const result = await this.auth.register({
      ...body,
      context: getRequestContext(req)
    });
    sendAuthFlowResult(res, result, 201);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = loginSchema.parse(req.body);
    const result = await this.auth.login({
      ...body,
      context: getRequestContext(req)
    });
    sendAuthFlowResult(res, result);
  };

  completeChallenge = async (req: Request, res: Response): Promise<void> => {
    const body = completeChallengeSchema.parse(req.body);
    const result = await this.auth.completeChallenge({
      flowId: getRouteParam(req, "flowId"),
      type: body.type,
      token: body.token,
      provider: body.provider,
      name: body.name,
      payload: body.payload,
      ...getRequestContext(req)
    });

    if (result.status === "blocked") {
      res.status(result.reason === "rate_limited" ? 429 : 403).json(result);
      return;
    }

    res.json({
      status: result.status,
      flowId: result.flow.id,
      flowStatus: result.flow.status,
      completedChallenges: result.flow.completedChallenges
    });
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

function sendAuthFlowResult(
  res: Response,
  result: AuthFlowResult,
  authenticatedStatus = 200
): void {
  if (result.status === "authenticated") {
    res.status(authenticatedStatus).json(result);
    return;
  }

  if (result.status === "blocked") {
    res.status(result.reason === "rate_limited" ? 429 : 403).json(result);
    return;
  }

  res.status(202).json(result);
}
