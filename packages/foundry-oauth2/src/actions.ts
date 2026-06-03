import type { ActionDefinition } from "foundation-core";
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

export type OAuth2ActionPolicyMap = Partial<Record<OAuth2ActionName, PolicySet>>;

export function createOAuth2ActionDefinitions(policies: OAuth2ActionPolicyMap = {}): ActionDefinition[] {
  return [
    defineOAuth2Action(oauth2ActionNames.connectionStartLink, policies),
    defineOAuth2Action(oauth2ActionNames.connectionCompleteLink, policies),
    defineOAuth2Action(oauth2ActionNames.connectionDisconnect, policies),
    defineOAuth2Action(oauth2ActionNames.connectionRefresh, policies),
    defineOAuth2Action(oauth2ActionNames.loginStart, policies),
    defineOAuth2Action(oauth2ActionNames.loginComplete, policies),
    defineOAuth2Action(oauth2ActionNames.connectionUse, policies)
  ];
}

function defineOAuth2Action(name: OAuth2ActionName, policies: OAuth2ActionPolicyMap): ActionDefinition {
  return {
    name,
    transaction: name === oauth2ActionNames.connectionStartLink || name === oauth2ActionNames.loginStart ? "none" : "optional",
    policies: policies[name]
  };
}
