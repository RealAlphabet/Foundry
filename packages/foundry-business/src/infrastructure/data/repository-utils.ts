export function now(): string {
  return new Date().toISOString();
}

export function idempotencyId(scope: string, key: string): string {
  return `${encodeURIComponent(scope)}:${encodeURIComponent(key)}`;
}

export function balanceId(walletId: string, currencyId: string): string {
  return `${encodeURIComponent(walletId)}:${encodeURIComponent(currencyId)}`;
}

export function normalizeBusinessLimit(limit: number | undefined): number {
  if (!Number.isInteger(limit) || limit === undefined || limit < 1) {
    return 100;
  }
  return Math.min(limit, 500);
}
