import type { NextFunction, Request, Response } from "express";
import type { AuthenticationService } from "../../core/services/index.js";
import { UnauthorizedError } from "../../core/services/index.js";
import { getBearerToken } from "../request-context.js";

export function requireAuth(auth: AuthenticationService) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = getBearerToken(req);
      if (!token) {
        throw new UnauthorizedError();
      }
      const principal = await auth.authenticate(token);
      req.user = principal.user;
      req.session = principal.session;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function optionalAuth(auth: AuthenticationService) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = getBearerToken(req);
      if (token) {
        const principal = await auth.authenticate(token);
        req.user = principal.user;
        req.session = principal.session;
      }
      next();
    } catch {
      next();
    }
  };
}
