import type {
  AclContext,
  AclDecision,
  AclEngine,
  AclResource,
  AclResourceLoader,
  AclResourceLoaderContext,
  AclResourceResolver,
  AclRule
} from "./types.js";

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

export class AclResourceLoaderRegistry implements AclResourceResolver {
  private readonly loaders = new Map<string, AclResourceLoader>();

  constructor(loaders: AclResourceLoader[] = []) {
    for (const loader of loaders) {
      this.register(loader);
    }
  }

  register(loader: AclResourceLoader): void {
    if (this.loaders.has(loader.type)) {
      throw new AclRegistryError(`ACL resource loader already registered: ${loader.type}`, "acl_resource_loader_already_registered");
    }
    this.loaders.set(loader.type, loader);
  }

  async resolve(context: AclResourceLoaderContext): Promise<AclResource | null> {
    return (await this.loaders.get(context.ref.type)?.load(context)) ?? null;
  }
}

export function defineAclResourceLoader(loader: AclResourceLoader): AclResourceLoader {
  return loader;
}
