import { BusinessError } from "./errors.js";
import type { BusinessRepositories } from "./repositories.js";

export class IdempotencyService {
  constructor(private readonly repos: BusinessRepositories) {}

  async run<T>(scope: string, key: string, work: () => Promise<T>): Promise<T> {
    return this.repos.transactions.run(async () => {
      const existing = await this.repos.idempotency.find(scope, key);
      if (existing?.status === "completed" && existing.responseJson) return JSON.parse(existing.responseJson) as T;
      if (existing) throw new BusinessError("Idempotency key is already in progress", "idempotency_in_progress");
      await this.repos.idempotency.create({ scope, key, status: "started" });
      const result = await work();
      await this.repos.idempotency.complete(scope, key, JSON.stringify(result));
      return result;
    });
  }
}
