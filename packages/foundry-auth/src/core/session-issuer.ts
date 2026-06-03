import type { EventBus } from "./event-bus.js";
import { UnauthorizedError } from "./errors.js";
import type { Clock, TokenService } from "./ports.js";
import type { SessionRepository, UserRepository } from "./repositories.js";
import { toPublicSession } from "./session.js";
import type { PublicSession, User } from "./types.js";
import {
  DEFAULT_SESSION_TTL_MS,
  type SessionIssueInput,
  type SessionIssueResult,
  type SessionIssuer,
  type SessionIssuerOptions,
  type SessionRevokeInput
} from "./auth-extensibility-types.js";

export class DefaultSessionIssuer implements SessionIssuer {
  private readonly ttlMs: number;

  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly tokens: TokenService,
    private readonly events: EventBus,
    private readonly clock: Clock,
    options: SessionIssuerOptions = {}
  ) {
    this.ttlMs = assertSessionTtlMs(options.ttlMs ?? DEFAULT_SESSION_TTL_MS);
  }

  async issue(input: SessionIssueInput): Promise<SessionIssueResult> {
    const user = input.user ?? (await this.findUser(input.subject));
    const issued = await this.tokens.issue();
    const expiresAt = new Date(this.clock.now().getTime() + this.ttlMs).toISOString();
    const session = await this.sessions.create({
      userId: user.id,
      tokenHash: issued.tokenHash,
      expiresAt,
      context: input.context
    });

    await this.events.emit("session.created", { sessionId: session.id }, { actorId: user.id });

    return {
      status: "authenticated",
      user,
      session: toPublicSession(session),
      token: issued.token
    };
  }

  async revoke(input: SessionRevokeInput): Promise<PublicSession> {
    const session = await this.sessions.revoke(input.sessionId, this.clock.now().toISOString());
    await this.events.emit("session.revoked", { sessionId: input.sessionId }, { actorId: input.actorId });
    return toPublicSession(session);
  }

  private async findUser(subject: SessionIssueInput["subject"]): Promise<User> {
    if (!subject || subject.type !== "user") {
      throw new UnauthorizedError("A user subject is required to issue a session");
    }
    const user = await this.users.findById(subject.id);
    if (!user) {
      throw new UnauthorizedError("User not found");
    }
    return user;
  }
}

export function assertSessionTtlMs(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("session.ttlMs must be a positive safe integer");
  }
  return value;
}
