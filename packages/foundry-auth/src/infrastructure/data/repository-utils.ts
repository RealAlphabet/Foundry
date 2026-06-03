export const RATE_LIMIT_TOKEN_SCALE = 1000;

export function challengeMatchesCompleted(
  challenge: { type: string; provider?: string; name?: string },
  completed: { type: string; provider?: string; name?: string }
): boolean {
  return (
    challenge.type === completed.type &&
    challenge.provider === completed.provider &&
    challenge.name === completed.name
  );
}

export function normalizeLimit(limit: number | undefined, max: number, fallback: number): number {
  if (!Number.isInteger(limit) || limit === undefined || limit < 1) return fallback;
  return Math.min(limit, max);
}

export function now(): string {
  return new Date().toISOString();
}

