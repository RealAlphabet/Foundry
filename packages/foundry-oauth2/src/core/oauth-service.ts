import type { SecretCipher } from "foundry-crypto";
import type { SubjectReference } from "foundry-governance";
import type { OAuthAuthorizationFlowRepository, OAuthConnectionRepository } from "./repositories.js";
import type {
  OAuthConnection,
  OAuthTokenSet,
  OAuthUserInfo
} from "./types.js";
import { ConflictError, NotFoundError } from "foundation-core";
import type { EventBus } from "foundry-events";
import type { OAuthProviderRegistry, OAuthProviderStrategy } from "./oauth-provider-strategy.js";
import type {
  OAuth2ConnectionPolicy,
  OAuth2LoginPolicy,
  OAuth2ProvisioningPolicy,
  OAuth2UserProvisioner
} from "./oauth-policies.js";
import { OAuthConnectionService } from "./oauth-connection-service.js";
import { sameSubject } from "./subjects.js";
import {
  OAuthAuthorizationFlowService,
  type OAuthFlowObservability,
  type CompleteOAuthFlowInput,
  type StartOAuthAuthorizationInput,
  type StartOAuthAuthorizationResult
} from "./oauth-authorization-flow-service.js";
import {
  OAuth2UnauthorizedError,
  type OAuth2AuthResult,
  type OAuth2EntityId,
  type OAuth2SessionIssuer
} from "./ports.js";

export type {
  CompleteOAuthFlowInput,
  StartOAuthAuthorizationInput,
  StartOAuthAuthorizationResult
} from "./oauth-authorization-flow-service.js";

export interface CompleteOAuthInput {
  subject: SubjectReference;
  providerKey: string;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
  metadata?: Record<string, unknown>;
}

export interface CompleteOAuthLoginInput {
  providerKey: string;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
  context?: {
    ipAddress?: string;
    userAgent?: string;
  };
  metadata?: Record<string, unknown>;
}

export interface OAuthServicePolicies {
  connection?: OAuth2ConnectionPolicy;
  login?: OAuth2LoginPolicy;
  provisioning?: OAuth2ProvisioningPolicy;
}

export interface OAuthServiceOptions {
  authorizationFlowTtlMs?: number;
  allowedRedirectUris?: readonly string[];
  observability?: OAuthFlowObservability;
}

export class OAuthService {
  readonly connections: OAuthConnectionService;
  private readonly flows: OAuthAuthorizationFlowService;

  constructor(
    private readonly registry: OAuthProviderRegistry,
    private readonly connectionRepository: OAuthConnectionRepository,
    authorizationFlows: OAuthAuthorizationFlowRepository,
    private readonly cipher: SecretCipher,
    private readonly events: EventBus,
    private readonly sessionIssuer?: OAuth2SessionIssuer,
    private readonly policies: OAuthServicePolicies = {},
    private readonly userProvisioner?: OAuth2UserProvisioner,
    options: OAuthServiceOptions = {}
  ) {
    this.connections = new OAuthConnectionService(registry, connectionRepository, cipher, events);
    this.flows = new OAuthAuthorizationFlowService(registry, authorizationFlows, cipher, options);
  }

  getAuthorizationUrl(providerKey: string, redirectUri: string, state: string, scopes?: string[]): string {
    return this.flows.getAuthorizationUrl(providerKey, redirectUri, state, scopes);
  }

  async startAuthorization(input: StartOAuthAuthorizationInput): Promise<StartOAuthAuthorizationResult> {
    return this.flows.startAuthorization(input);
  }

  async completeLinkFlow(input: CompleteOAuthFlowInput & { actorId: OAuth2EntityId }): Promise<OAuthConnection> {
    const { flow, codeVerifier } = await this.flows.consumeFlow(input, "link");
    if (flow.actorId !== input.actorId) {
      throw new OAuth2UnauthorizedError("OAuth flow actor mismatch");
    }
    return this.complete({
      subject: { type: "user", id: input.actorId },
      providerKey: input.providerKey,
      code: input.code,
      redirectUri: input.redirectUri,
      codeVerifier,
      metadata: { ...input.metadata, oauthFlowId: flow.id }
    });
  }

  async completeLoginFlow(input: CompleteOAuthFlowInput): Promise<OAuth2AuthResult> {
    const { flow, codeVerifier } = await this.flows.consumeFlow(input, "login");
    return this.completeLogin({
      providerKey: input.providerKey,
      code: input.code,
      redirectUri: input.redirectUri,
      codeVerifier,
      context: input.context,
      metadata: { ...input.metadata, oauthFlowId: flow.id }
    });
  }

  async complete(input: CompleteOAuthInput): Promise<OAuthConnection> {
    const strategy = this.registry.get(input.providerKey);
    const tokens = await strategy.exchangeCodeForTokens({
      code: input.code,
      redirectUri: input.redirectUri,
      codeVerifier: input.codeVerifier
    });
    const profile = await strategy.getUserInfo(tokens);
    const existing = await this.connectionRepository.findByProviderUser(
      strategy.providerKey,
      profile.providerUserId
    );

    if (existing && !sameSubject(existing.subject, input.subject)) {
      throw new ConflictError("OAuth account already linked");
    }

    const policyDecision = await this.policies.connection?.evaluate({
      providerKey: strategy.providerKey,
      providerType: strategy.providerType,
      providerUserId: profile.providerUserId,
      subject: input.subject,
      profile,
      metadata: input.metadata
    });
    if (policyDecision?.effect === "deny") {
      throw new OAuth2UnauthorizedError(policyDecision.message ?? policyDecision.reason);
    }

    const connection = await this.connectionRepository.create({
      subject: input.subject,
      providerKey: strategy.providerKey,
      providerType: strategy.providerType,
      providerUserId: profile.providerUserId,
      accessTokenEncrypted: await this.cipher.encrypt(tokens.accessToken),
      refreshTokenEncrypted: tokens.refreshToken
        ? await this.cipher.encrypt(tokens.refreshToken)
        : undefined,
      loginEnabled: policyDecision?.loginEnabled ?? strategy.login?.enabledByDefault ?? false,
      scopes: tokens.scopes
    });

    await this.events.emit(
      "oauth.connected",
      {
        providerKey: strategy.providerKey,
        providerType: strategy.providerType,
        connectionId: connection.id,
        loginEnabled: connection.loginEnabled
      },
      { actorId: input.subject.id }
    );

    return connection;
  }

  async completeLogin(input: CompleteOAuthLoginInput): Promise<OAuth2AuthResult> {
    if (!this.sessionIssuer) {
      throw new Error("OAuth2 login requires a compatible session issuer");
    }
    const strategy = this.registry.get(input.providerKey);
    const tokens = await strategy.exchangeCodeForTokens({
      code: input.code,
      redirectUri: input.redirectUri,
      codeVerifier: input.codeVerifier
    });
    const profile = await strategy.getUserInfo(tokens);
    const connection = await this.connectionRepository.findByProviderUser(
      strategy.providerKey,
      profile.providerUserId
    );

    if (!connection) {
      return this.provisionAndLogin({
        strategy,
        profile,
        tokens,
        context: input.context,
        metadata: input.metadata
      });
    }

    if (!connection.loginEnabled) {
      throw new OAuth2UnauthorizedError("OAuth account is not enabled for login");
    }

    const policyDecision = await this.policies.login?.evaluate({
      providerKey: strategy.providerKey,
      providerType: strategy.providerType,
      providerUserId: profile.providerUserId,
      connectionId: connection.id,
      subject: connection.subject,
      profile,
      metadata: input.metadata
    });
    if (policyDecision?.effect === "deny") {
      throw new OAuth2UnauthorizedError(policyDecision.message ?? policyDecision.reason);
    }

    if (connection.subject.type !== "user") {
      throw new OAuth2UnauthorizedError("OAuth subject cannot be used for auth login");
    }

    return this.sessionIssuer.issue({
      subject: connection.subject,
      context: input.context,
      metadata: {
        providerKey: strategy.providerKey,
        providerType: strategy.providerType,
        providerUserId: profile.providerUserId,
        oauthConnectionId: connection.id
      }
    });
  }

  list(subject: SubjectReference): Promise<OAuthConnection[]> {
    return this.connections.list(subject);
  }

  async disconnect(subject: SubjectReference, connectionId: OAuth2EntityId): Promise<void> {
    return this.connections.disconnect(subject, connectionId);
  }

  private async provisionAndLogin(input: {
    strategy: OAuthProviderStrategy;
    profile: OAuthUserInfo;
    tokens: OAuthTokenSet;
    context?: CompleteOAuthLoginInput["context"];
    metadata?: Record<string, unknown>;
  }): Promise<OAuth2AuthResult> {
    if (!this.policies.provisioning) {
      throw new OAuth2UnauthorizedError("OAuth account is not linked");
    }

    const decision = await this.policies.provisioning.evaluate({
      providerKey: input.strategy.providerKey,
      providerType: input.strategy.providerType,
      providerUserId: input.profile.providerUserId,
      profile: input.profile,
      metadata: input.metadata
    });
    if (decision.effect === "deny") {
      throw new OAuth2UnauthorizedError(decision.message ?? decision.reason);
    }

    const loginEnabled = decision.loginEnabled ?? input.strategy.login?.enabledByDefault ?? true;
    if (!loginEnabled) {
      throw new OAuth2UnauthorizedError("OAuth account is not enabled for login");
    }

    const user = decision.effect === "create_user"
      ? await this.createProvisionedUser(input)
      : undefined;
    const subject = decision.effect === "link_to_user"
      ? decision.subject
      : { type: "user" as const, id: user!.id };

    if (subject.type !== "user") {
      throw new OAuth2UnauthorizedError("OAuth subject cannot be used for auth login");
    }

    const connection = await this.connectionRepository.create({
      subject,
      providerKey: input.strategy.providerKey,
      providerType: input.strategy.providerType,
      providerUserId: input.profile.providerUserId,
      accessTokenEncrypted: await this.cipher.encrypt(input.tokens.accessToken),
      refreshTokenEncrypted: input.tokens.refreshToken
        ? await this.cipher.encrypt(input.tokens.refreshToken)
        : undefined,
      loginEnabled,
      scopes: input.tokens.scopes
    });

    await this.events.emit(
      "oauth.connected",
      {
        providerKey: input.strategy.providerKey,
        providerType: input.strategy.providerType,
        connectionId: connection.id,
        loginEnabled: connection.loginEnabled
      },
      { actorId: subject.id }
    );

    return this.sessionIssuer!.issue({
      user,
      subject: user ? undefined : subject,
      context: input.context,
      metadata: {
        providerKey: input.strategy.providerKey,
        providerType: input.strategy.providerType,
        providerUserId: input.profile.providerUserId,
        oauthConnectionId: connection.id
      }
    });
  }

  private async createProvisionedUser(input: {
    strategy: OAuthProviderStrategy;
    profile: OAuthUserInfo;
    metadata?: Record<string, unknown>;
  }) {
    if (!this.userProvisioner) {
      throw new Error("OAuth2 provisioning requires a userProvisioner");
    }
    return this.userProvisioner.createUserFromOAuth2({
      providerKey: input.strategy.providerKey,
      providerType: input.strategy.providerType,
      providerUserId: input.profile.providerUserId,
      profile: input.profile,
      metadata: input.metadata
    });
  }
}
