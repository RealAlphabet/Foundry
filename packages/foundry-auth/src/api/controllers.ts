import type { Request, Response } from "express";
import {
  sendActionInterruption,
  type ActionContext,
  type ActionRunner
} from "foundation-core";
import { z } from "zod";
import type {
  AuthenticationService,
  AuthFlowResult,
  BackupCodeService,
  PasskeyService,
  TotpService
} from "../core/index.js";
import { authActionNames } from "../core/index.js";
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
  constructor(
    private readonly auth: AuthenticationService,
    private readonly actions: ActionRunner
  ) {}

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
    const session = await this.actions.run(
      authActionNames.sessionRevoke,
      createAuthenticatedActionContext(req, authActionNames.sessionRevoke, {
        target: { type: "auth.session", id: req.session!.id },
        metadata: { revokedSessionId: req.session!.id }
      }),
      () => this.auth.logout(req.session!.id)
    );
    if (sendActionInterruption(res, session)) return;
    res.json({ session });
  };

  me = async (req: Request, res: Response): Promise<void> => {
    const result = await this.actions.run(
      authActionNames.me,
      createAuthenticatedActionContext(req, authActionNames.me),
      () => ({
        user: req.user,
        session: req.session
      })
    );
    if (sendActionInterruption(res, result)) return;
    res.json(result);
  };
}

export class SessionController {
  constructor(
    private readonly auth: AuthenticationService,
    private readonly actions: ActionRunner
  ) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const sessions = await this.actions.run(
      authActionNames.sessionList,
      createAuthenticatedActionContext(req, authActionNames.sessionList),
      () => this.auth.listSessions(req.user!.id)
    );
    if (sendActionInterruption(res, sessions)) return;
    res.json({ sessions });
  };

  revoke = async (req: Request, res: Response): Promise<void> => {
    const session = await this.auth.revokeSession(req.user!.id, getRouteParam(req, "id"));
    res.json({ session });
  };
}

export class TotpController {
  constructor(
    private readonly totp: TotpService,
    private readonly actions: ActionRunner
  ) {}

  setup = async (req: Request, res: Response): Promise<void> => {
    const label = req.user!.email;
    const setup = await this.actions.run(
      authActionNames.totpSetup,
      createAuthenticatedActionContext(req, authActionNames.totpSetup, {
        target: { type: "auth.totp_secret" }
      }),
      () => this.totp.startSetup(req.user!.id, label)
    );
    if (sendActionInterruption(res, setup)) return;
    res.status(201).json(setup);
  };

  verify = async (req: Request, res: Response): Promise<void> => {
    const body = verifyTotpSchema.parse(req.body);
    const valid = await this.actions.run(
      authActionNames.totpVerify,
      createAuthenticatedActionContext(req, authActionNames.totpVerify, {
        target: { type: "auth.totp_secret" }
      }),
      () => this.totp.verify(req.user!.id, body.code)
    );
    if (sendActionInterruption(res, valid)) return;
    res.json({ valid });
  };

  disable = async (req: Request, res: Response): Promise<void> => {
    const result = await this.actions.run(
      authActionNames.totpDisable,
      createAuthenticatedActionContext(req, authActionNames.totpDisable, {
        target: { type: "auth.totp_secret" }
      }),
      async () => {
        await this.totp.disable(req.user!.id);
        return null;
      }
    );
    if (sendActionInterruption(res, result)) return;
    res.status(204).end();
  };
}

export class SecurityController {
  constructor(
    private readonly totp: TotpService,
    private readonly backupCodes: BackupCodeService,
    private readonly passkeys: PasskeyService,
    private readonly actions: ActionRunner
  ) {}

  totpStatus = async (req: Request, res: Response): Promise<void> => {
    const enabled = await this.actions.run(
      authActionNames.totpStatus,
      createAuthenticatedActionContext(req, authActionNames.totpStatus, {
        target: { type: "auth.totp_secret" }
      }),
      () => this.totp.isEnabled(req.user!.id)
    );
    if (sendActionInterruption(res, enabled)) return;
    res.json({ enabled });
  };

  backupCodeMetadata = async (req: Request, res: Response): Promise<void> => {
    const metadata = await this.actions.run(
      authActionNames.backupCodesMetadata,
      createAuthenticatedActionContext(req, authActionNames.backupCodesMetadata, {
        target: { type: "auth.backup_code" }
      }),
      () => this.backupCodes.metadata(req.user!.id)
    );
    if (sendActionInterruption(res, metadata)) return;
    res.json(metadata);
  };

  regenerateBackupCodes = async (req: Request, res: Response): Promise<void> => {
    const codes = await this.actions.run(
      authActionNames.backupCodesRegenerate,
      createAuthenticatedActionContext(req, authActionNames.backupCodesRegenerate, {
        target: { type: "auth.backup_code" }
      }),
      () => this.backupCodes.regenerate(req.user!.id)
    );
    if (sendActionInterruption(res, codes)) return;
    res.status(201).json(codes);
  };

  listPasskeys = async (req: Request, res: Response): Promise<void> => {
    const passkeys = await this.actions.run(
      authActionNames.passkeysList,
      createAuthenticatedActionContext(req, authActionNames.passkeysList, {
        target: { type: "auth.passkey" }
      }),
      () => this.passkeys.list(req.user!.id)
    );
    if (sendActionInterruption(res, passkeys)) return;
    res.json({ passkeys });
  };

  registerPasskey = async (req: Request, res: Response): Promise<void> => {
    const body = registerPasskeySchema.parse(req.body);
    const passkey = await this.actions.run(
      authActionNames.passkeysRegister,
      createAuthenticatedActionContext(req, authActionNames.passkeysRegister, {
        target: { type: "auth.passkey" }
      }),
      () => this.passkeys.register({
        userId: req.user!.id,
        ...body
      })
    );
    if (sendActionInterruption(res, passkey)) return;
    res.status(201).json({ passkey });
  };

  deletePasskey = async (req: Request, res: Response): Promise<void> => {
    const id = getRouteParam(req, "id");
    const result = await this.actions.run(
      authActionNames.passkeysDelete,
      createAuthenticatedActionContext(req, authActionNames.passkeysDelete, {
        target: { type: "auth.passkey", id }
      }),
      async () => {
        await this.passkeys.delete(req.user!.id, id);
        return null;
      }
    );
    if (sendActionInterruption(res, result)) return;
    res.status(204).end();
  };
}

function createAuthenticatedActionContext(
  req: Request,
  action: string,
  options: {
    target?: ActionContext["target"];
    metadata?: Record<string, unknown>;
  } = {}
): ActionContext {
  const context = getRequestContext(req);
  const userId = req.user!.id;
  const route = req.route?.path;

  return {
    action,
    subject: { type: "user", id: userId },
    actor: { type: "user", id: userId },
    actorId: userId,
    subjectKey: `user:${userId}`,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    target: options.target,
    request: {
      method: req.method,
      path: req.path,
      route: typeof route === "string" ? route : undefined
    },
    metadata: {
      userId,
      sessionId: req.session?.id,
      ...options.metadata
    }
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
