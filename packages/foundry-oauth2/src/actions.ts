import type { ActionAclMode, ActionCheck, ActionDefinition, ActionHooks } from "foundation-core";
import type { PolicySet } from "foundry-policy";

export const oauth2ActionNames = {
  connectionStartLink: "oauth2.connection.start_link",
  connectionCompleteLink: "oauth2.connection.complete_link",
  connectionDisconnect: "oauth2.connection.disconnect",
  connectionRefresh: "oauth2.connection.refresh",
  loginStart: "oauth2.login.start",
  loginComplete: "oauth2.login.complete",
  connectionUse: "oauth2.connection.use"
} as const;

export type OAuth2ActionName = (typeof oauth2ActionNames)[keyof typeof oauth2ActionNames];

export interface OAuth2ActionOptions {
  policies?: PolicySet;
  acl?: ActionAclMode;
  checks?: ActionCheck[];
  hooks?: ActionHooks;
}

export type OAuth2ActionOptionsMap = Partial<Record<OAuth2ActionName, OAuth2ActionOptions>>;
export type OAuth2ActionPolicyMap = Partial<Record<OAuth2ActionName, PolicySet>>;

export function createOAuth2ActionDefinitions(options: OAuth2ActionOptionsMap = {}): ActionDefinition[] {
  return [
    defineOAuth2Action(oauth2ActionNames.connectionStartLink, options),
    defineOAuth2Action(oauth2ActionNames.connectionCompleteLink, options),
    defineOAuth2Action(oauth2ActionNames.connectionDisconnect, options),
    defineOAuth2Action(oauth2ActionNames.connectionRefresh, options),
    defineOAuth2Action(oauth2ActionNames.loginStart, options),
    defineOAuth2Action(oauth2ActionNames.loginComplete, options),
    defineOAuth2Action(oauth2ActionNames.connectionUse, options)
  ];
}

export function oauth2ActionOptionsFromPolicies(policies: OAuth2ActionPolicyMap = {}): OAuth2ActionOptionsMap {
  return Object.fromEntries(Object.entries(policies).map(([name, policySet]) => [name, { policies: policySet }])) as OAuth2ActionOptionsMap;
}

function defineOAuth2Action(name: OAuth2ActionName, options: OAuth2ActionOptionsMap): ActionDefinition {
  const overrides = options[name];
  return {
    name,
    transaction: name === oauth2ActionNames.connectionStartLink || name === oauth2ActionNames.loginStart ? "none" : "optional",
    policies: overrides?.policies,
    acl: overrides?.acl,
    checks: overrides?.checks,
    hooks: overrides?.hooks
  };
}
