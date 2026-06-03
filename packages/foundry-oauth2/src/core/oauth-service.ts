import { createHash, randomBytes } from "node:crypto";
import type {
  AuthResult,
  EntityId,
  SecretCipher,
  SessionIssuer
} from "foundry-auth";
import type { SubjectReference } from "foundry-governance";
import { UnauthorizedError } from "foundry-auth";
import type { OAuthAuthorizationFlowRepository, OAuthConnectionRepository } from "./repositories.js";
import type {
  OAuthAuthorizationKind,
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

export interface CompleteOAuthInput {
  subject: SubjectReference;
  providerKey: string;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
  metadata?: Record<string, unknown>;
}

export interface StartOAuthAuthorizationInput {
  providerKey: string;
  kind: OAuthAuthorizationKind;
  redirectUri: string;
  scopes?: string[];
  actorId?: EntityId;
  subjectKey: string;
}

export interface StartOAuthAuthorizationResult {
  authorizationUrl: string;
  state: string;
  expiresAt: string;
}

export interface CompleteOAuthFlowInput {
  providerKey: string;
  state: string;
  code: string;
  redirectUri: string;
  actorId?: EntityId;
  context?: CompleteOAuthLoginInput["context"];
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
}

export class OAuthService {
  readonly connections: OAuthConnectionService;
  private readonly authorizationFlowTtlMs: number;

  constructor(
    private readonly registry: OAuthProviderRegistry,
    private readonly connectionRepository: OAuthConnectionRepository,
    private readonly authorizationFlows: OAuthAuthorizationFlowRepository,
    private readonly cipher: SecretCipher,
    private readonly events: EventBus,
    private readonly sessionIssuer?: SessionIssuer,
    private readonly policies: OAuthServicePolicies = {},
    private readonly userProvisioner?: OAuth2UserProvisioner,
    private readonly options: OAuthServiceOptions = {}
  ) {
    this.authorizationFlowTtlMs = assertPositiveSafeInteger(
      options.authorizationFlowTtlMs ?? 1000 * 60 * 10,
      "oauth2.authorizationFlowTtlMs"
    );
    this.connections = new OAuthConnectionService(registry, connectionRepository, cipher, events);
  }

  getAuthorizationUrl(providerKey: string, redirectUri: string, state: string, scopes?: string[]): string {
    return this.registry.get(providerKey).getAuthorizationUrl({ redirectUri, state, scopes });
  }

  async startAuthorization(input: StartOAuthAuthorizationInput): Promise<StartOAuthAuthorizationResult> {
    const strategy = this.registry.get(input.providerKey);
    this.assertRedirectUriAllowed(strategy, input.redirectUri);

    const state = randomToken();
    const codeVerifier = randomToken();
    const codeChallenge = pkceChallenge(codeVerifier);
    const expiresAt = new Date(Date.now() + this.authorizationFlowTtlMs).toISOString();
    const scopes = input.scopes ?? [];
    await this.authorizationFlows.create({
      stateHash: hashSecret(state),
      providerKey: strategy.providerKey,
      kind: input.kind,
      actorId: input.actorId,
      subjectKey: input.subjectKey,
      redirectUri: input.redirectUri,
      scopes,
      codeVerifierEncrypted: await this.cipher.encrypt(codeVerifier),
      expiresAt
    });

    return {
      authorizationUrl: strategy.getAuthorizationUrl({
        redirectUri: input.redirectUri,
        state,
        scopes,
        codeChallenge,
        codeChallengeMethod: "S256"
      }),
      state,
      expiresAt
    };
  }

  async completeLinkFlow(input: CompleteOAuthFlowInput & { actorId: EntityId }): Promise<OAuthConnection> {
    const { flow, codeVerifier } = await this.consumeFlow(input, "link");
    if (flow.actorId !== input.actorId) {
      throw new UnauthorizedError("OAuth flow actor mismatch");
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

  async completeLoginFlow(input: CompleteOAuthFlowInput): Promise<AuthResult> {
    const { flow, codeVerifier } = await this.consumeFlow(input, "login");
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
      throw new UnauthorizedError(policyDecision.message ?? policyDecision.reason);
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

  async completeLogin(input: CompleteOAuthLoginInput): Promise<AuthResult> {
    if (!this.sessionIssuer) {
      throw new Error("OAuth2 login requires a SessionIssuer from foundry-auth");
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
      throw new UnauthorizedError("OAuth account is not enabled for login");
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
      throw new UnauthorizedError(policyDecision.message ?? policyDecision.reason);
    }

    if (connection.subject.type !== "user") {
      throw new UnauthorizedError("OAuth subject cannot be used for auth login");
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

  async disconnect(subject: SubjectReference, connectionId: EntityId): Promise<void> {
    return this.connections.disconnect(subject, connectionId);
  }

  private async consumeFlow(input: CompleteOAuthFlowInput, kind: OAuthAuthorizationKind) {
    const strategy = this.registry.get(input.providerKey);
    const flow = await this.authorizationFlows.consume(hashSecret(input.state), new Date().toISOString());
    if (!flow) {
      throw new UnauthorizedError("Invalid OAuth state");
    }
    if (flow.kind !== kind || flow.providerKey !== strategy.providerKey) {
      throw new UnauthorizedError("OAuth flow mismatch");
    }
    if (flow.redirectUri !== input.redirectUri) {
      throw new UnauthorizedError("OAuth redirect URI mismatch");
    }
    return {
      flow,
      codeVerifier: await this.cipher.decrypt(flow.codeVerifierEncrypted)
    };
  }

  private assertRedirectUriAllowed(strategy: OAuthProviderStrategy, redirectUri: string): void {
    const allowed = new Set([
      ...(this.options.allowedRedirectUris ?? []),
      ...(strategy.allowedRedirectUris ?? [])
    ]);
    if (allowed.size === 0) {
      throw new Error(`OAuth2 redirect URI allowlist is required for provider: ${strategy.providerKey}`);
    }
    if (!allowed.has(redirectUri)) {
      throw new UnauthorizedError("OAuth redirect URI is not allowed");
    }
  }

  private async provisionAndLogin(input: {
    strategy: OAuthProviderStrategy;
    profile: OAuthUserInfo;
    tokens: OAuthTokenSet;
    context?: CompleteOAuthLoginInput["context"];
    metadata?: Record<string, unknown>;
  }): Promise<AuthResult> {
    if (!this.policies.provisioning) {
      throw new UnauthorizedError("OAuth account is not linked");
    }

    const decision = await this.policies.provisioning.evaluate({
      providerKey: input.strategy.providerKey,
      providerType: input.strategy.providerType,
      providerUserId: input.profile.providerUserId,
      profile: input.profile,
      metadata: input.metadata
    });
    if (decision.effect === "deny") {
      throw new UnauthorizedError(decision.message ?? decision.reason);
    }

    const loginEnabled = decision.loginEnabled ?? input.strategy.login?.enabledByDefault ?? true;
    if (!loginEnabled) {
      throw new UnauthorizedError("OAuth account is not enabled for login");
    }

    const user = decision.effect === "create_user"
      ? await this.createProvisionedUser(input)
      : undefined;
    const subject = decision.effect === "link_to_user"
      ? decision.subject
      : { type: "user" as const, id: user!.id };

    if (subject.type !== "user") {
      throw new UnauthorizedError("OAuth subject cannot be used for auth login");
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

  async enableLogin(subject: SubjectReference, connectionId: EntityId): Promise<OAuthConnection> {
    return this.setLoginEnabled(subject, connectionId, true);
  }

  async disableLogin(subject: SubjectReference, connectionId: EntityId): Promise<OAuthConnection> {
    return this.setLoginEnabled(subject, connectionId, false);
  }

  async disconnect(subject: SubjectReference, connectionId: EntityId): Promise<void> {
    const connection = await this.requireOwnedConnection(subject, connectionId);
    await this.connections.delete(connection.id);
    await this.events.emit("oauth.disconnected", { connectionId }, { actorId: subject.id });
  }

  async refresh(subject: SubjectReference, connectionId: EntityId): Promise<OAuthConnection> {
    const connection = await this.requireOwnedConnection(subject, connectionId);
    if (!connection.refreshTokenEncrypted) {
      throw new UnauthorizedError("OAuth connection has no refresh token");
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
    connectionId: EntityId,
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

  private async requireOwnedConnection(subject: SubjectReference, connectionId: EntityId): Promise<OAuthConnection> {
    const connection = await this.connections.findById(connectionId);
    if (!connection || !sameSubject(connection.subject, subject)) {
      throw new NotFoundError("OAuth connection not found");
    }
    return connection;
  }
}

function sameSubject(left: SubjectReference, right: SubjectReference): boolean {
  return left.type === right.type && left.id === right.id;
}

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

function pkceChallenge(verifier: string): string {
  return hashSecret(verifier);
}

function assertPositiveSafeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  return value;
}
