import type { SecurityAction, SecurityCheck, SecurityPolicyMap } from "./security-types.js";

export class SecurityPolicyRegistry {
  private readonly policies = new Map<SecurityAction, SecurityCheck[]>();

  constructor(policies: SecurityPolicyMap = {}) {
    for (const [action, checks] of Object.entries(policies)) {
      if (checks?.length) {
        this.set(action, checks);
      }
    }
  }

  set(action: SecurityAction, checks: SecurityCheck[]): void {
    this.policies.set(action, [...checks]);
  }

  append(action: SecurityAction, check: SecurityCheck): void {
    const existing = this.policies.get(action) ?? [];
    this.policies.set(action, [...existing, check]);
  }

  get(action: SecurityAction): SecurityCheck[] {
    return this.policies.get(action) ?? [];
  }
}
