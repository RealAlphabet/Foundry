import type { ActionDefinition, ModuleActionOptions } from "./action-types.js";

export function applyModuleActionOptions<T extends ActionDefinition>(
  definition: T,
  overrides: ModuleActionOptions | undefined
): T {
  if (!overrides) return definition;
  return {
    ...definition,
    policies: overrides.policies,
    acl: overrides.acl,
    checks: overrides.checks,
    challengeMode: overrides.challengeMode,
    hooks: overrides.hooks,
    security: overrides.security ?? definition.security
  };
}
