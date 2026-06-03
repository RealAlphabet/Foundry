import type { AclResourceLoader, AclRule } from "foundry-acl";
import type { PolicyDefinition, PolicyRegistry } from "foundry-policy";
import type {
  FoundryModule,
  FoundryModulePolicyDeclaration,
  FoundryModuleRuntimeRegistry,
  FoundryRegisteredModule,
  FoundryRuntime
} from "./foundry-module.js";

export interface FoundryModuleRegistryOptions {
  runtime: FoundryRuntime;
  policies?: RegisterablePolicyRegistry;
  acl?: {
    rules?: RegisterableAclRuleRegistry;
    loaders?: RegisterableAclResourceLoaderRegistry;
  };
  providedDependencies?: readonly string[];
}

export interface RegisterablePolicyRegistry {
  register<TConfig>(definition: PolicyDefinition<any, TConfig>): void;
}

export interface RegisterableAclRuleRegistry {
  register(rule: AclRule): void;
}

export interface RegisterableAclResourceLoaderRegistry {
  register(loader: AclResourceLoader): void;
}

export class FoundryModuleRegistry implements FoundryModuleRuntimeRegistry {
  private readonly runtime: FoundryRuntime;
  private readonly policies?: RegisterablePolicyRegistry;
  private readonly acl?: FoundryModuleRegistryOptions["acl"];
  private readonly providedDependencies = new Set<string>();
  private readonly modules = new Map<string, FoundryRegisteredModule>();

  constructor(options: FoundryModuleRegistryOptions) {
    this.runtime = options.runtime;
    this.policies = options.policies;
    this.acl = options.acl;
    for (const dependency of options.providedDependencies ?? []) {
      this.providedDependencies.add(dependency);
    }
  }

  has(name: string): boolean {
    return this.modules.has(name) || this.providedDependencies.has(name);
  }

  list(): FoundryRegisteredModule[] {
    return [...this.modules.values()];
  }

  async register(module: FoundryModule): Promise<void> {
    this.validateModule(module);
    this.validateDependencies(module);

    this.modules.set(module.name, { name: module.name, version: module.version });
    this.registerActions(module);
    this.registerPolicies(module);
    this.registerAcl(module);
    this.registerObservability(module);

    await module.register(this.runtime);
  }

  private validateModule(module: FoundryModule): void {
    if (!module.name) {
      throw new FoundryModuleRegistryError("Foundry module name is required", "module_name_required");
    }
    if (this.modules.has(module.name)) {
      throw new FoundryModuleRegistryError(`Foundry module already registered: ${module.name}`, "module_already_registered");
    }
  }

  private validateDependencies(module: FoundryModule): void {
    for (const dependency of module.dependencies ?? []) {
      if (dependency.required === false) continue;
      if (!this.has(dependency.name)) {
        throw new FoundryModuleRegistryError(
          `Foundry module dependency is missing: ${module.name} requires ${dependency.name}`,
          "module_dependency_missing"
        );
      }
    }
  }

  private registerActions(module: FoundryModule): void {
    for (const action of module.actions ?? []) {
      this.runtime.actions.register(action);
    }
  }

  private registerPolicies(module: FoundryModule): void {
    const definitions = (module.policies ?? []).filter(isPolicyDefinition);
    if (definitions.length > 0 && !this.policies) {
      throw new FoundryModuleRegistryError(
        `Foundry module declares policies but no policy registry is configured: ${module.name}`,
        "module_policy_registry_required"
      );
    }
    for (const definition of definitions) {
      this.policies!.register(definition);
    }
  }

  private registerAcl(module: FoundryModule): void {
    const rules = module.acl?.rules ?? [];
    const loaders = module.acl?.loaders ?? [];

    if (rules.length > 0 && !this.acl?.rules) {
      throw new FoundryModuleRegistryError(
        `Foundry module declares ACL rules but no ACL rule registry is configured: ${module.name}`,
        "module_acl_rule_registry_required"
      );
    }
    if (loaders.length > 0 && !this.acl?.loaders) {
      throw new FoundryModuleRegistryError(
        `Foundry module declares ACL resource loaders but no ACL resource loader registry is configured: ${module.name}`,
        "module_acl_loader_registry_required"
      );
    }

    for (const rule of rules) {
      this.acl!.rules!.register(rule);
    }
    for (const loader of loaders) {
      this.acl!.loaders!.register(loader);
    }
  }

  private registerObservability(module: FoundryModule): void {
    for (const check of module.observability?.healthChecks ?? []) {
      if (typeof check !== "string") {
        this.runtime.observability.health.register(check);
      }
    }
    for (const provider of module.observability?.diagnostics ?? []) {
      if (typeof provider !== "string") {
        this.runtime.observability.diagnostics.register(provider);
      }
    }
  }
}

export class FoundryModuleRegistryError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}

function isPolicyDefinition(value: FoundryModulePolicyDeclaration): value is PolicyDefinition {
  return typeof (value as { evaluate?: unknown }).evaluate === "function";
}

export function isRegisterablePolicyRegistry(value: unknown): value is PolicyRegistry {
  return Boolean(value && typeof (value as { register?: unknown }).register === "function");
}
