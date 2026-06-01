import type { Request } from "express";
import { DomainError } from "../core/services/index.js";
import type { RequestContext } from "../core/types/index.js";

export function getRequestContext(req: Request): RequestContext {
  return {
    userAgent: req.header("user-agent") ?? undefined,
    ipAddress: req.ip
  };
}

export function getBearerToken(req: Request): string | null {
  const header = req.header("authorization");
  if (!header?.startsWith("Bearer ")) {
    return null;
  }
  return header.slice("Bearer ".length).trim();
}

export function getRouteParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string") {
    throw new DomainError(`Missing route parameter: ${name}`, "invalid_route_parameter", 400);
  }
  return value;
}
