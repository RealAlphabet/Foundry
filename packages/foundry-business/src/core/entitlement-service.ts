import type { Entitlement, SubjectReference } from "./types.js";
import type { BusinessRepositories } from "./repositories.js";
import type { BusinessEventPublisher } from "./outbox-services.js";

export class EntitlementService {
  constructor(private readonly repos: BusinessRepositories, private readonly events: BusinessEventPublisher) {}

  async grant(subject: SubjectReference, key: string, expiresAt?: string): Promise<Entitlement> {
    const entitlement = await this.repos.entitlements.grant({ subject, key, expiresAt, revokedAt: undefined });
    await this.events.emit("entitlement.granted", { entitlementId: entitlement.id, key, subject }, subject);
    return entitlement;
  }

  list(subject: SubjectReference): Promise<Entitlement[]> {
    return this.repos.entitlements.listBySubject(subject);
  }
}
