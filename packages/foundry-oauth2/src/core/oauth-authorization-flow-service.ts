import type { SecretCipher } from "foundry-crypto";
import type { OAuthAuthorizationFlowRepository } from "./repositories.js";
import type { OAuthAuthorizationKind } from "./types.js";
import type { OAuthProviderRegistry, OAuthProviderStrategy } from "./oauth-provider-strategy.js";
import { assertPositiveSafeInteger, hashSecret, pkceChallenge, randomToken } from "./oauth-flow-utils.js";
import { OAuth2UnauthorizedError, type OAuth2EntityId } from "./ports.js";

export interface StartOAuthAuthorizationInput {
  providerKey: string;
  kind: OAuthAuthorizationKind;
  redirectUri: string;
  scopes?: string[];
  actorId?: OAuth2EntityId;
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
  actorId?: OAuth2EntityId;
  context?: {
    ipAddress?: string;
    userAgent?: string;
  };
  metadata?: Record<string, unknown>;
}

export interface OAuthAuthorizationFlowServiceOptions {
  authorizationFlowTtlMs?: number;
  allowedRedirectUris?: readonly string[];
  observability?: OAuthFlowObservability;
}

export interface OAuthFlowObservability {
  metrics?: {
    increment(name: string, value?: number, tags?: Record<string, string | number | boolean | undefined>): void;
    observe(name: string, value: number, tags?: Record<string, string | number | boolean | undefined>): void;
  };
}

export class OAuthAuthorizationFlowService {
  private readonly authorizationFlowTtlMs: number;

  constructor(
    private readonly registry: OAuthProviderRegistry,
    private readonly authorizationFlows: OAuthAuthorizationFlowRepository,
    private readonly cipher: SecretCipher,
    private readonly options: OAuthAuthorizationFlowServiceOptions = {}
  ) {
    this.authorizationFlowTtlMs = assertPositiveSafeInteger(
      options.authorizationFlowTtlMs ?? 1000 * 60 * 10,
      "oauth2.authorizationFlowTtlMs"
    );
  }

  getAuthorizationUrl(providerKey: string, redirectUri: string, state: string, scopes?: string[]): string {
    return this.registry.get(providerKey).getAuthorizationUrl({ redirectUri, state, scopes });
  }

  async startAuthorization(input: StartOAuthAuthorizationInput): Promise<StartOAuthAuthorizationResult> {
    return this.instrument("start", input.providerKey, async () => {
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
    });
  }

  async consumeFlow(input: CompleteOAuthFlowInput, kind: OAuthAuthorizationKind) {
    return this.instrument(`consume.${kind}`, input.providerKey, async () => {
    const strategy = this.registry.get(input.providerKey);
    const flow = await this.authorizationFlows.consume(hashSecret(input.state), new Date().toISOString());
    if (!flow) {
      throw new OAuth2UnauthorizedError("Invalid OAuth state");
    }
    if (flow.kind !== kind || flow.providerKey !== strategy.providerKey) {
      throw new OAuth2UnauthorizedError("OAuth flow mismatch");
    }
    if (flow.redirectUri !== input.redirectUri) {
      throw new OAuth2UnauthorizedError("OAuth redirect URI mismatch");
    }
    return {
      flow,
      codeVerifier: await this.cipher.decrypt(flow.codeVerifierEncrypted)
    };
    });
  }

  private assertRedirectUriAllowed(strategy: OAuthProviderStrategy, redirectUri: string): void {
    const allowed = new Set([...(this.options.allowedRedirectUris ?? []), ...(strategy.allowedRedirectUris ?? [])]);
    if (allowed.size === 0) {
      throw new Error(`OAuth2 redirect URI allowlist is required for provider: ${strategy.providerKey}`);
    }
    if (!allowed.has(redirectUri)) {
      throw new OAuth2UnauthorizedError("OAuth redirect URI is not allowed");
    }
  }

  private async instrument<T>(operation: string, providerKey: string, work: () => Promise<T>): Promise<T> {
    const started = Date.now();
    const tags = { operation, providerKey };
    try {
      const result = await work();
      this.safeMetrics((metrics) => {
        metrics.increment("foundry.oauth2.flow.operation", 1, { ...tags, status: "ok" });
        metrics.observe("foundry.oauth2.flow.duration_ms", Date.now() - started, { ...tags, status: "ok" });
      });
      return result;
    } catch (error) {
      this.safeMetrics((metrics) => {
        metrics.increment("foundry.oauth2.flow.operation", 1, { ...tags, status: "error" });
        metrics.observe("foundry.oauth2.flow.duration_ms", Date.now() - started, { ...tags, status: "error" });
      });
      throw error;
    }
  }

  private safeMetrics(work: (metrics: NonNullable<OAuthFlowObservability["metrics"]>) => void): void {
    const metrics = this.options.observability?.metrics;
    if (!metrics) return;
    try {
      work(metrics);
    } catch {
      // Observability must not affect OAuth behavior.
    }
  }
}
