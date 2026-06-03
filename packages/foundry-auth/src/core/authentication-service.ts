import type {
  PasswordCredentialRepository,
  SessionRepository,
  UserRepository
} from "./repositories.js";
import type {
  AuthenticatedPrincipal,
  PublicSession,
  RequestContext,
  User
} from "./types.js";
import { ActionPipeline, type ActionRunner } from "foundation-core";
import { toPublicSession } from "./session.js";
import {
  assertPasswordPolicy,
  NoopSecurityService,
  SimplePasswordPolicy,
  type CompleteSecurityChallengeInput,
  type CompleteSecurityChallengeResult,
  type ConsumeSecurityFlowInput,
  type PasswordPolicy,
  type SecurityFlowInterruption
} from "../security/index.js";
import { ConflictError, NotFoundError } from "foundation-core";
import { UnauthorizedError } from "./errors.js";
import type { EventBus } from "./event-bus.js";
import type { Clock, PasswordHasher, TokenService } from "./ports.js";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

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

export interface AuthResult {
  status: "authenticated";
  user: User;
  session: PublicSession;
  token: string;
}

export type AuthFlowResult = AuthResult | SecurityFlowInterruption;

export class AuthenticationService {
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
    private readonly actions: ActionRunner = new ActionPipeline({ security })
  ) {}

  async register(input: RegisterInput): Promise<AuthFlowResult> {
    const result = await this.actions.run("auth.register", {
      flowId: input.flowId,
      subjectKey: this.emailSubject("auth.register", input.email),
      metadata: { email: input.email },
      ...input.context
    }, async () => {
      assertPasswordPolicy(
        await this.passwordPolicy.validate({
          password: input.password,
          email: input.email,
          username: input.username,
          displayName: input.displayName
        })
      );

      if (await this.users.findByEmail(input.email)) {
        throw new ConflictError("Email already registered");
      }

      if (await this.users.findByUsername(input.username)) {
        throw new ConflictError("Username already registered");
      }

      const user = await this.users.create({
        email: input.email,
        username: input.username,
        displayName: input.displayName,
        avatarUrl: input.avatarUrl
      });
      const passwordHash = await this.passwords.hash(input.password);
      await this.credentials.create(user.id, passwordHash);
      await this.events.emit("user.created", { userId: user.id }, { actorId: user.id });

      return this.createSession(user, input.context);
    }, { consumeFlowOnSuccess: true });

    return result as AuthFlowResult;
  }

  async login(input: LoginInput): Promise<AuthFlowResult> {
    const result = await this.actions.run("auth.login.password", {
      flowId: input.flowId,
      subjectKey: this.emailSubject("auth.login.password", input.email),
      metadata: { email: input.email },
      ...input.context
    }, async () => {
      const user = await this.users.findByEmail(input.email);
      if (!user) {
        throw new UnauthorizedError("Invalid credentials");
      }

      const credential = await this.credentials.findByUserId(user.id);
      const valid = credential
        ? await this.passwords.verify(credential.passwordHash, input.password)
        : false;

      if (!valid) {
        throw new UnauthorizedError("Invalid credentials");
      }

      return this.createSession(user, input.context);
    }, { consumeFlowOnSuccess: true });

    return result as AuthFlowResult;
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
    const session = await this.sessions.revoke(sessionId, this.clock.now().toISOString());
    await this.events.emit("session.revoked", { sessionId }, { actorId: session.userId });
    return toPublicSession(session);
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

      const session = await this.sessions.revoke(sessionId, this.clock.now().toISOString());
      await this.events.emit("session.revoked", { sessionId }, { actorId });
      return toPublicSession(session);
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

  private async createSession(user: User, context?: RequestContext): Promise<AuthResult> {
    const issued = await this.tokens.issue();
    const expiresAt = new Date(this.clock.now().getTime() + SESSION_TTL_MS).toISOString();
    const session = await this.sessions.create({
      userId: user.id,
      tokenHash: issued.tokenHash,
      expiresAt,
      context
    });

    await this.events.emit("session.created", { sessionId: session.id }, { actorId: user.id });

    return {
      status: "authenticated",
      user,
      session: toPublicSession(session),
      token: issued.token
    };
  }

  private emailSubject(action: string, email: string): string {
    return `${action}:email:${email.toLowerCase()}`;
  }
}
