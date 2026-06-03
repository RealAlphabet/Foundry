import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { DomainError } from "../../core/services/index.js";

export function errorMiddleware(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof DomainError) {
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        issues: getErrorIssues(error)
      }
    });
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "validation_error",
        message: "Invalid request",
        issues: error.issues
      }
    });
    return;
  }

  if (error instanceof Error) {
    res.status(500).json({
      error: {
        code: "internal_error",
        message: error.message
      }
    });
    return;
  }

  res.status(500).json({
    error: {
      code: "internal_error",
      message: "Unexpected error"
    }
  });
}

function getErrorIssues(error: unknown): unknown {
  return error && typeof error === "object" && "issues" in error
    ? (error as { issues: unknown }).issues
    : undefined;
}
