import type {
  PasswordCredentialRepository,
  SessionRepository,
  UserRepository
} from "./repositories.js";
import type {
  AuthenticatedPrincipal,
  RequestContext,
  PublicSession
} from "./types.js";
import { ActionPipeline, type ActionRunner } from "foundation-core";
import {
  NoopSecurityService,
  SimplePasswordPolicy,
  type CompleteSecurityChallengeInput,
  type CompleteSecurityChallengeResult,
  type ConsumeSecurityFlowInput,
  type PasswordPolicy,
  type SecurityFlowInterruption
} from "../security/index.js";
import { NotFoundError } from "foundation-core";
import { toPublicSession } from "./session.js";
import { UnauthorizedError } from "./errors.js";
import type { EventBus } from "./event-bus.js";
import type { Clock, PasswordHasher, TokenService } from "./ports.js";
import {
  DefaultSessionIssuer,
  AuthMethodRegistry,
  PasswordCredentialVerifier,
  PasswordLoginProvider,
  PasswordRegistrationProvider,
  type AuthFlowResult,
  type AuthResult,
  type SessionIssuer
} from "./auth-extensibility.js";

export interface RegisterInput {
  email: string;
  username: string;
  displayName: string;
  password: string;
  avatarUrl?: string;
  flowId?: string;
  context?: RequestContext;
}

export interface LoginInput {
  email: string;
  password: string;
  flowId?: string;
  context?: RequestContext;
}

interface AuthenticationSecurityPort {
  interruptIfNeeded(
    action: string,
    input?: Record<string, unknown>
  ): Promise<SecurityFlowInterruption | null>;
  completeChallenge(input: CompleteSecurityChallengeInput): Promise<CompleteSecurityChallengeResult>;
  consumeFlow(input: ConsumeSecurityFlowInput): Promise<unknown>;
}

export type { AuthFlowResult, AuthResult } from "./auth-extensibility.js";

export class AuthenticationService {
  private readonly sessionIssuer: SessionIssuer;
  private readonly methods: AuthMethodRegistry;

  constructor(
    private readonly users: UserRepository,
    private readonly credentials: PasswordCredentialRepository,
    private readonly sessions: SessionRepository,
    private readonly passwords: PasswordHasher,
    private readonly tokens: TokenService,
    private readonly events: EventBus,
    private readonly clock: Clock,
    private readonly security: AuthenticationSecurityPort = new NoopSecurityService(),
    private readonly passwordPolicy: PasswordPolicy = new SimplePasswordPolicy(),
    private readonly actions: ActionRunner = new ActionPipeline({ security }),
    sessionIssuer?: SessionIssuer,
    methods?: AuthMethodRegistry
  ) {
    this.sessionIssuer = sessionIssuer ?? new DefaultSessionIssuer(this.users, this.sessions, this.tokens, this.events, this.clock);
    this.methods = methods ?? new AuthMethodRegistry();
    if (!this.methods.get("password.register")) {
      this.methods.register(new PasswordRegistrationProvider(
        this.users,
        this.credentials,
        this.passwords,
        this.events,
        this.passwordPolicy,
        this.sessionIssuer,
        this.actions
      ));
    }
    if (!this.methods.get("password.login")) {
      this.methods.register(new PasswordLoginProvider(
        this.users,
        this.credentials,
        new PasswordCredentialVerifier(this.passwords),
        this.sessionIssuer,
        this.actions
      ));
    }
  }

  async register(input: RegisterInput): Promise<AuthFlowResult> {
    return this.requireMethod<RegisterInput>("password.register").start(input);
  }

  async login(input: LoginInput): Promise<AuthFlowResult> {
    return this.requireMethod<LoginInput>("password.login").start(input);
  }

  startPasskeyLogin(input: { context?: RequestContext; metadata?: Record<string, unknown> } = {}): Promise<AuthFlowResult> {
    return this.requireMethod("passkey.login").start(input);
  }

  completePasskeyLogin(input: {
    flowId: string;
    credentialId: string;
    payload: unknown;
    context?: RequestContext;
    metadata?: Record<string, unknown>;
  }): Promise<AuthFlowResult> {
    const method = this.requireMethod("passkey.login");
    if (!method.complete) {
      throw new UnauthorizedError("Passkey login method cannot complete flows");
    }
    return method.complete({
      flowId: input.flowId,
      context: input.context,
      metadata: input.metadata,
      payload: {
        flowId: input.flowId,
        credentialId: input.credentialId,
        payload: input.payload
      }
    });
  }

  completeChallenge(input: CompleteSecurityChallengeInput): Promise<CompleteSecurityChallengeResult> {
    return this.actions.run(
      `auth.flow.complete:${input.type}`,
      {
        flowId: input.flowId,
        subject: input.userId ? { type: "user", id: input.userId } : undefined,
        actorId: input.actorId,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        metadata: {
          ...input.metadata,
          userId: input.userId,
          sessionId: input.sessionId,
          email: input.email
        }
      },
      () => this.security.completeChallenge(input),
      { security: false }
    ) as Promise<CompleteSecurityChallengeResult>;
  }

  async authenticate(token: string): Promise<AuthenticatedPrincipal> {
    const tokenHash = await this.tokens.hash(token);
    const session = await this.sessions.findByTokenHash(tokenHash);
    const now = this.clock.now().toISOString();

    if (!session || session.revokedAt || session.expiresAt <= now) {
      throw new UnauthorizedError();
    }

    const user = await this.users.findById(session.userId);
    if (!user) {
      throw new UnauthorizedError();
    }

    return { user, session };
  }

  async logout(sessionId: string): Promise<PublicSession> {
    const session = await this.sessions.findById(sessionId);
    return this.sessionIssuer.revoke({ actorId: session?.userId ?? "unknown", sessionId });
  }

  async listSessions(userId: string): Promise<PublicSession[]> {
    const sessions = await this.sessions.listByUserId(userId);
    return sessions.map(toPublicSession);
  }

  async revokeSession(actorId: string, sessionId: string): Promise<PublicSession> {
    const result = await this.actions.run("auth.session.revoke", {
      subject: { type: "user", id: actorId },
      actor: { type: "user", id: actorId },
      actorId,
      metadata: { sessionId, userId: actorId }
    }, async () => {
      const current = await this.sessions.findById(sessionId);
      if (!current || current.userId !== actorId) {
        throw new NotFoundError("Session not found");
      }

      return this.sessionIssuer.revoke({ actorId, sessionId });
    });

    if ("status" in result) {
      throw new UnauthorizedError(
        result.status === "blocked"
          ? result.message ?? "Security policy blocked the request"
          : "Security challenge required"
      );
    }
    return result;
  }

  issueSession(input: Parameters<SessionIssuer["issue"]>[0]): Promise<AuthResult> {
    return this.sessionIssuer.issue(input);
  }

  registerMethod(provider: Parameters<AuthMethodRegistry["register"]>[0]): void {
    this.methods.register(provider);
  }

  private requireMethod<TInput extends { flowId?: string; context?: RequestContext; metadata?: Record<string, unknown> }>(name: string) {
    const method = this.methods.get<TInput>(name);
    if (!method) {
      throw new Error(`Auth method is not registered: ${name}`);
    }
    return method;
  }
}
