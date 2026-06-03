import type { Request, Response } from "express";
import { z } from "zod";
import type {
  AuthenticationService,
  AuthFlowResult,
  BackupCodeService,
  PasskeyService,
  TotpService
} from "../core/index.js";
import { getRequestContext, getRouteParam } from "./request-context.js";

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

const passkeyLoginCompleteSchema = z.object({
  flowId: z.string().uuid(),
  credentialId: z.string().min(1),
  payload: z.unknown()
});

const completeChallengeSchema = z.object({
  type: z.enum(["captcha", "totp", "backup_code", "passkey", "custom"]),
  token: z.string().min(1).optional(),
  provider: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  payload: z.unknown().optional()
});

const verifyTotpSchema = z.object({
  code: z.string().min(6)
});

const registerPasskeySchema = z.object({
  credentialId: z.string().min(1),
  name: z.string().min(1),
  publicKey: z.string().min(1),
  counter: z.number().int().nonnegative().optional(),
  transports: z.array(z.string()).optional()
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

  startPasskeyLogin = async (req: Request, res: Response): Promise<void> => {
    const result = await this.auth.startPasskeyLogin({
      context: getRequestContext(req)
    });
    sendAuthFlowResult(res, result);
  };

  completePasskeyLogin = async (req: Request, res: Response): Promise<void> => {
    const body = passkeyLoginCompleteSchema.parse(req.body);
    const result = await this.auth.completePasskeyLogin({
      flowId: body.flowId,
      credentialId: body.credentialId,
      payload: body.payload,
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

export class TotpController {
  constructor(private readonly totp: TotpService) {}

  setup = async (req: Request, res: Response): Promise<void> => {
    const label = req.user!.email;
    const setup = await this.totp.startSetup(req.user!.id, label);
    res.status(201).json(setup);
  };

  verify = async (req: Request, res: Response): Promise<void> => {
    const body = verifyTotpSchema.parse(req.body);
    const valid = await this.totp.verify(req.user!.id, body.code);
    res.json({ valid });
  };

  disable = async (req: Request, res: Response): Promise<void> => {
    await this.totp.disable(req.user!.id);
    res.status(204).end();
  };
}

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
