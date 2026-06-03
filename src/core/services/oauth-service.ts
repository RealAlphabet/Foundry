import type { OAuthConnectionRepository } from "../repositories/index.js";
import type { EntityId, OAuthConnection } from "../types/index.js";
import { ConflictError, NotFoundError } from "./errors.js";
import type { EventBus } from "foundry-events";
import type { OAuthProviderRegistry } from "./oauth-provider-strategy.js";
import type { SecretCipher } from "./ports.js";

export interface CompleteOAuthInput {
  actorId: EntityId;
  provider: string;
  code: string;
  redirectUri: string;
}

export class OAuthService {
  constructor(
    private readonly registry: OAuthProviderRegistry,
    private readonly connections: OAuthConnectionRepository,
    private readonly cipher: SecretCipher,
    private readonly events: EventBus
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
