import type {
  AccountLinkingPolicy,
  AuthResult,
  EntityId,
  SecretCipher,
  SessionIssuer
} from "foundry-auth";
import { UnauthorizedError } from "foundry-auth";
import type { OAuthConnectionRepository } from "./repositories.js";
import type { OAuthConnection } from "./types.js";
import { ConflictError, NotFoundError } from "foundation-core";
import type { EventBus } from "foundry-events";
import type { OAuthProviderRegistry } from "./oauth-provider-strategy.js";

export interface CompleteOAuthInput {
  actorId: EntityId;
  provider: string;
  code: string;
  redirectUri: string;
}

export interface CompleteOAuthLoginInput {
  provider: string;
  code: string;
  redirectUri: string;
  context?: {
    ipAddress?: string;
    userAgent?: string;
  };
}

export class OAuthService {
  constructor(
    private readonly registry: OAuthProviderRegistry,
    private readonly connections: OAuthConnectionRepository,
    private readonly cipher: SecretCipher,
    private readonly events: EventBus,
    private readonly sessionIssuer?: SessionIssuer,
    private readonly accountLinkingPolicy?: AccountLinkingPolicy
  ) {}

  getAuthorizationUrl(provider: string, redirectUri: string, state: string, scopes?: string[]): string {
    return this.registry.get(provider).getAuthorizationUrl({ redirectUri, state, scopes });
  }

  async complete(input: CompleteOAuthInput): Promise<OAuthConnection> {
    const strategy = this.registry.get(input.provider);
    const tokens = await strategy.exchangeCodeForTokens({
      code: input.code,
      redirectUri: input.redirectUri
    });
    const profile = await strategy.getUserInfo(tokens);
    const existing = await this.connections.findByProviderUser(
      strategy.provider,
      profile.providerUserId
    );

    if (existing && existing.userId !== input.actorId) {
      throw new ConflictError("OAuth account already linked");
    }

    const connection = await this.connections.create({
      userId: input.actorId,
      provider: strategy.provider,
      providerUserId: profile.providerUserId,
      accessTokenEncrypted: await this.cipher.encrypt(tokens.accessToken),
      refreshTokenEncrypted: tokens.refreshToken
        ? await this.cipher.encrypt(tokens.refreshToken)
        : undefined,
      scopes: tokens.scopes
    });

    await this.events.emit(
      "oauth.connected",
      { provider: strategy.provider, connectionId: connection.id },
      { actorId: input.actorId }
    );

    return connection;
  }

  async completeLogin(input: CompleteOAuthLoginInput): Promise<AuthResult> {
    if (!this.sessionIssuer) {
      throw new Error("OAuth2 login requires a SessionIssuer from foundry-auth");
    }
    const strategy = this.registry.get(input.provider);
    const tokens = await strategy.exchangeCodeForTokens({
      code: input.code,
      redirectUri: input.redirectUri
    });
    const profile = await strategy.getUserInfo(tokens);
    const connection = await this.connections.findByProviderUser(
      strategy.provider,
      profile.providerUserId
    );

    if (!connection) {
      throw new UnauthorizedError("OAuth account is not linked");
    }

    const policyDecision = await this.accountLinkingPolicy?.evaluate({
      provider: strategy.provider,
      providerUserId: profile.providerUserId,
      subject: { type: "user", id: connection.userId },
      profile: {
        email: profile.email,
        username: profile.username,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl
      }
    });
    if (policyDecision?.effect === "deny") {
      throw new UnauthorizedError(policyDecision.message ?? policyDecision.reason);
    }

    return this.sessionIssuer.issue({
      subject: { type: "user", id: connection.userId },
      context: input.context,
      metadata: {
        provider: strategy.provider,
        providerUserId: profile.providerUserId,
        oauthConnectionId: connection.id
      }
    });
  }

  list(userId: EntityId): Promise<OAuthConnection[]> {
    return this.connections.listByUserId(userId);
  }

  async disconnect(actorId: EntityId, connectionId: EntityId): Promise<void> {
    const connection = await this.connections.findById(connectionId);
    if (!connection || connection.userId !== actorId) {
      throw new NotFoundError("OAuth connection not found");
    }

    await this.connections.delete(connectionId);
    await this.events.emit("oauth.disconnected", { connectionId }, { actorId });
  }
}
