import type { SubjectReference } from "foundry-governance";
import type { OAuth2EntityId, OAuth2ProvisionedUser } from "./ports.js";
import type { OAuthProviderKey, OAuthProviderType, OAuthUserInfo } from "./types.js";

export interface OAuth2PolicyBaseInput {
  providerKey: OAuthProviderKey;
  providerType: OAuthProviderType;
  providerUserId: string;
  profile: OAuthUserInfo;
  metadata?: Record<string, unknown>;
}

export interface OAuth2ConnectionPolicyInput extends OAuth2PolicyBaseInput {
  subject: SubjectReference;
}

export type OAuth2ConnectionPolicyDecision =
  | { effect: "allow"; loginEnabled?: boolean }
  | { effect: "link_to_user"; loginEnabled?: boolean }
  | { effect: "deny"; reason: string; message?: string };

export interface OAuth2ConnectionPolicy {
  evaluate(input: OAuth2ConnectionPolicyInput): Promise<OAuth2ConnectionPolicyDecision>;
}

export type OAuth2ConnectionDecisionStrategy = OAuth2ConnectionPolicy;

export interface OAuth2LoginPolicyInput extends OAuth2PolicyBaseInput {
  connectionId: OAuth2EntityId;
  subject: SubjectReference;
}

export type OAuth2LoginPolicyDecision =
  | { effect: "allow" }
  | { effect: "authenticate_connection" }
  | { effect: "deny"; reason: string; message?: string };

export interface OAuth2LoginPolicy {
  evaluate(input: OAuth2LoginPolicyInput): Promise<OAuth2LoginPolicyDecision>;
}

export type OAuth2LoginDecisionStrategy = OAuth2LoginPolicy;

export type OAuth2ProvisioningPolicyDecision =
  | { effect: "create_user"; loginEnabled?: boolean }
  | { effect: "link_to_user"; subject: SubjectReference; loginEnabled?: boolean }
  | { effect: "deny"; reason: string; message?: string };

export interface OAuth2ProvisioningPolicy {
  evaluate(input: OAuth2PolicyBaseInput): Promise<OAuth2ProvisioningPolicyDecision>;
}

export type OAuth2ProvisioningStrategy = OAuth2ProvisioningPolicy;

export interface OAuth2UserProvisionerInput extends OAuth2PolicyBaseInput {}

export interface OAuth2UserProvisioner {
  createUserFromOAuth2(input: OAuth2UserProvisionerInput): Promise<OAuth2ProvisionedUser>;
}
