import { NotFoundError } from "foundation-core";
import type { SecretCipher } from "foundry-crypto";
import type { EventBus } from "foundry-events";
import type { SubjectReference } from "foundry-governance";
import type { OAuthProviderRegistry } from "./oauth-provider-strategy.js";
import type { OAuthConnectionRepository } from "./repositories.js";
import type { OAuthConnection } from "./types.js";
import { sameSubject } from "./subjects.js";
import { OAuth2UnauthorizedError, type OAuth2EntityId } from "./ports.js";

export class OAuthConnectionService {
  constructor(
    private readonly registry: OAuthProviderRegistry,
    private readonly connections: OAuthConnectionRepository,
    private readonly cipher: SecretCipher,
    private readonly events: EventBus
  ) {}

  list(subject: SubjectReference): Promise<OAuthConnection[]> {
    return this.connections.listBySubject(subject);
  }

  async enableLogin(subject: SubjectReference, connectionId: OAuth2EntityId): Promise<OAuthConnection> {
    return this.setLoginEnabled(subject, connectionId, true);
  }

  async disableLogin(subject: SubjectReference, connectionId: OAuth2EntityId): Promise<OAuthConnection> {
    return this.setLoginEnabled(subject, connectionId, false);
  }

  async disconnect(subject: SubjectReference, connectionId: OAuth2EntityId): Promise<void> {
    const connection = await this.requireOwnedConnection(subject, connectionId);
    await this.connections.delete(connection.id);
    await this.events.emit("oauth.disconnected", { connectionId }, { actorId: subject.id });
  }

  async refresh(subject: SubjectReference, connectionId: OAuth2EntityId): Promise<OAuthConnection> {
    const connection = await this.requireOwnedConnection(subject, connectionId);
    if (!connection.refreshTokenEncrypted) {
      throw new OAuth2UnauthorizedError("OAuth connection has no refresh token");
    }
    const strategy = this.registry.get(connection.providerKey);
    const refreshToken = await this.cipher.decrypt(connection.refreshTokenEncrypted);
    const tokens = await strategy.refreshTokens(refreshToken);
    const updated = await this.connections.updateTokens(connection.id, {
      accessTokenEncrypted: await this.cipher.encrypt(tokens.accessToken),
      refreshTokenEncrypted: tokens.refreshToken
        ? await this.cipher.encrypt(tokens.refreshToken)
        : connection.refreshTokenEncrypted,
      scopes: tokens.scopes
    });
    await this.events.emit(
      "oauth.refreshed",
      { connectionId: updated.id, providerKey: updated.providerKey },
      { actorId: subject.id }
    );
    return updated;
  }

  private async setLoginEnabled(
    subject: SubjectReference,
    connectionId: OAuth2EntityId,
    enabled: boolean
  ): Promise<OAuthConnection> {
    const connection = await this.requireOwnedConnection(subject, connectionId);
    const updated = await this.connections.setLoginEnabled(connection.id, enabled);
    await this.events.emit(
      enabled ? "oauth.login_enabled" : "oauth.login_disabled",
      { connectionId: updated.id, providerKey: updated.providerKey },
      { actorId: subject.id }
    );
    return updated;
  }

  private async requireOwnedConnection(subject: SubjectReference, connectionId: OAuth2EntityId): Promise<OAuthConnection> {
    const connection = await this.connections.findById(connectionId);
    if (!connection || !sameSubject(connection.subject, subject)) {
      throw new NotFoundError("OAuth connection not found");
    }
    return connection;
  }
}
