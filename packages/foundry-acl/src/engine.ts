import type { AclContext, AclDecision, AclEngine, AclRule } from "./types.js";

export class AclRuleRegistry implements AclEngine {
  private readonly rules = new Map<string, AclRule>();

  constructor(rules: AclRule[] = []) {
    for (const rule of rules) {
      this.register(rule);
    }
  }

  register(rule: AclRule): void {
    if (this.rules.has(rule.name)) {
      throw new AclRegistryError(`ACL rule already registered: ${rule.name}`, "acl_rule_already_registered");
    }
    this.rules.set(rule.name, rule);
  }

  async can(context: AclContext): Promise<AclDecision> {
    for (const rule of this.rules.values()) {
      const decision = await rule.evaluate(context);
      if (!decision.allowed) {
        return decision;
      }
    }
    return { allowed: true };
  }
}

export class AclRegistryError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}

export function defineAclRule(rule: AclRule): AclRule {
  return rule;
}
