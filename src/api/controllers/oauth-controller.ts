import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import type { OAuthService } from "../../core/services/index.js";
import { getRouteParam } from "../request-context.js";

const authorizeSchema = z.object({
  redirectUri: z.string().url(),
  scopes: z.union([z.string(), z.array(z.string())]).optional()
});

const callbackSchema = z.object({
  code: z.string().min(1),
  redirectUri: z.string().url()
});

function parseScopes(value: string | string[] | undefined): string[] | undefined {
  if (!value) {
    return undefined;
  }
  return Array.isArray(value) ? value : value.split(" ").filter(Boolean);
}

export class OAuthController {
  constructor(private readonly oauth: OAuthService) {}

  authorize = async (req: Request, res: Response): Promise<void> => {
    const query = authorizeSchema.parse(req.query);
    const state = randomBytes(16).toString("base64url");
    const authorizationUrl = this.oauth.getAuthorizationUrl(
      getRouteParam(req, "provider"),
      query.redirectUri,
      state,
      parseScopes(query.scopes)
    );
    res.json({ authorizationUrl, state });
  };

  complete = async (req: Request, res: Response): Promise<void> => {
    const body = callbackSchema.parse(req.body);
    const connection = await this.oauth.complete({
      actorId: req.user!.id,
      provider: getRouteParam(req, "provider"),
      code: body.code,
      redirectUri: body.redirectUri
    });
    res.status(201).json({ connection });
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const connections = await this.oauth.list(req.user!.id);
    res.json({ connections });
  };

  disconnect = async (req: Request, res: Response): Promise<void> => {
    await this.oauth.disconnect(req.user!.id, getRouteParam(req, "id"));
    res.status(204).end();
  };
}
