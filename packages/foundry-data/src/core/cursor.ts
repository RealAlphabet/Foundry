import { DataValidationError } from "./errors.js";

export interface DecodedCursor {
  values: unknown[];
}

export function encodeCursor(values: unknown[]): string {
  return Buffer.from(JSON.stringify({ values }), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): DecodedCursor {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as DecodedCursor;
    if (!parsed || !Array.isArray(parsed.values)) {
      throw new Error("Invalid cursor payload");
    }
    return parsed;
  } catch {
    throw new DataValidationError("Invalid pagination cursor");
  }
}
