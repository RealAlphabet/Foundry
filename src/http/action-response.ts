import type { Response } from "express";
import type { ActionInterruption } from "../core/actions/index.js";

export function sendActionResult<T>(res: Response, result: T | ActionInterruption, status = 200): boolean {
  if (!isActionInterruption(result)) {
    res.status(status).json(result);
    return false;
  }
  sendActionInterruption(res, result);
  return true;
}

export function sendActionInterruption(res: Response, value: unknown): value is ActionInterruption {
  if (!isActionInterruption(value)) return false;
  if (value.status === "challenge_required") {
    res.status(202).json(value);
    return true;
  }
  res.status(value.reason === "rate_limited" ? 429 : 403).json(value);
  return true;
}

export function isActionInterruption(value: unknown): value is ActionInterruption {
  return (
    !!value &&
    typeof value === "object" &&
    "status" in value &&
    ((value as { status?: unknown }).status === "blocked" || (value as { status?: unknown }).status === "challenge_required")
  );
}
