import { randomBytes } from "node:crypto";
import type { ActionRunner } from "foundation-core";
import type { AuthFlowManager, SecurityFlowInterruption } from "../security/index.js";
import type { EventBus } from "./event-bus.js";
import type { Clock, PasswordHasher, TokenService } from "./ports.js";
import type {
  PasswordCredentialRepository,
  PasskeyRepository,
  SessionRepository,
  UserRepository
} from "./repositories.js";
import type { PublicSession, RequestContext, User } from "./types.js";
import { ConflictError } from "foundation-core";
import { assertPasswordPolicy, type PasswordPolicy } from "../security/index.js";
import { UnauthorizedError } from "./errors.js";
import { toPublicSession } from "./session.js";
import type { PasskeyService } from "./passkey-service.js";

export const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

export interface SessionIssuerOptions {
  ttlMs?: number;
}

export interface AuthResult {
  status: "authenticated";
  user: User;
  session: PublicSession;
  token: string;
}

export type AuthFlowResult = AuthResult | SecurityFlowInterruption;

export interface AuthMethodStartInput {
  flowId?: string;
  context?: RequestContext;
  metadata?: Record<string, unknown>;
}

export interface AuthMethodCompleteInput extends AuthMethodStartInput {
  payload: Record<string, unknown>;
}

export type AuthMethodStartResult = AuthFlowResult;
export type AuthMethodCompleteResult = AuthFlowResult;

export interface AuthMethodProvider<TInput extends AuthMethodStartInput = AuthMethodStartInput> {
  name: string;
  action: string;
  start(input: TInput): Promise<AuthFlowResult>;
  complete?(input: AuthMethodCompleteInput): Promise<AuthFlowResult>;
}

export class AuthMethodRegistry {
  private readonly providers = new Map<string, AuthMethodProvider<any>>();

  constructor(providers: AuthMethodProvider<any>[] = []) {
    for (const provider of providers) {
      this.register(provider);
    }
  }

  register<TInput extends AuthMethodStartInput>(provider: AuthMethodProvider<TInput>): void {
    this.providers.set(provider.name, provider);
  }

  get<TInput extends AuthMethodStartInput = AuthMethodStartInput>(name: string): AuthMethodProvider<TInput> | null {
    return this.providers.get(name) as AuthMethodProvider<TInput> | undefined ?? null;
  }

  list(): AuthMethodProvider[] {
    return [...this.providers.values()];
  }
}

export interface AuthFlowStartInput extends AuthMethodStartInput {
  method: string;
  payload: Record<string, unknown>;
}

export interface AuthFlowCompleteInput extends AuthMethodCompleteInput {
  method: string;
}

export interface AuthFlowHandler {
  action: string;
  start(input: AuthFlowStartInput): Promise<AuthFlowResult>;
  complete(input: AuthFlowCompleteInput): Promise<AuthFlowResult>;
}

export interface CredentialVerifyInput {
  user: User;
  credential: unknown;
  secret: string;
  context?: RequestContext;
}

export interface CredentialVerifyResult {
  valid: boolean;
  reason?: string;
}

export interface CredentialVerifier {
  type: string;
  verify(input: CredentialVerifyInput): Promise<CredentialVerifyResult>;
}

export interface SessionIssueInput {
  subject?: { type: string; id: string };
  user?: User;
  context?: RequestContext;
  metadata?: Record<string, unknown>;
}

export interface SessionIssueResult extends AuthResult {}

export interface SessionIssuer {
  issue(input: SessionIssueInput): Promise<SessionIssueResult>;
  revoke(input: SessionRevokeInput): Promise<PublicSession>;
}

export interface SessionRevokeInput {
  actorId: string;
  sessionId: string;
}

export interface AccountLinkingPolicyInput {
  provider: string;
  providerUserId: string;
  subject?: { type: string; id: string };
  profile?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export type AccountLinkingPolicyDecision =
  | { effect: "allow" }
  | { effect: "deny"; reason: string; message?: string };

export interface AccountLinkingPolicy {
  evaluate(input: AccountLinkingPolicyInput): Promise<AccountLinkingPolicyDecision>;
}

export class PasswordCredentialVerifier implements CredentialVerifier {
  readonly type = "password";

  constructor(private readonly passwords: PasswordHasher) {}

  async verify(input: CredentialVerifyInput): Promise<CredentialVerifyResult> {
    if (typeof input.credential !== "object" || input.credential === null) {
      return { valid: false, reason: "invalid_credential_payload" };
    }
    const passwordHash = (input.credential as { passwordHash?: unknown }).passwordHash;
    if (typeof passwordHash !== "string") {
      return { valid: false, reason: "missing_password_hash" };
    }
    return {
      valid: await this.passwords.verify(passwordHash, input.secret)
    };
  }
}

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
    const user = input.user ?? await this.findUser(input.subject);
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

export interface PasswordRegisterInput extends AuthMethodStartInput {
  email: string;
  username: string;
  displayName: string;
  password: string;
  avatarUrl?: string;
}

export interface PasswordLoginInput extends AuthMethodStartInput {
  email: string;
  password: string;
}

export interface PasskeyLoginStartInput extends AuthMethodStartInput {}

export interface PasskeyLoginCompleteInput extends AuthMethodStartInput {
  flowId: string;
  credentialId: string;
  payload: unknown;
}

export class PasswordRegistrationProvider implements AuthMethodProvider<PasswordRegisterInput> {
  readonly name = "password.register";
  readonly action = "auth.register";

  constructor(
    private readonly users: UserRepository,
    private readonly credentials: PasswordCredentialRepository,
    private readonly passwords: PasswordHasher,
    private readonly events: EventBus,
    private readonly passwordPolicy: PasswordPolicy,
    private readonly sessionIssuer: SessionIssuer,
    private readonly actions: ActionRunner
  ) {}

  async start(input: PasswordRegisterInput): Promise<AuthFlowResult> {
    const result = await this.actions.run(this.action, {
      flowId: input.flowId,
      subjectKey: emailSubject(this.action, input.email),
      metadata: { ...input.metadata, email: input.email },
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

      return this.sessionIssuer.issue({ user, context: input.context });
    }, { consumeFlowOnSuccess: true });

    return result as AuthFlowResult;
  }
}

export class PasswordLoginProvider implements AuthMethodProvider<PasswordLoginInput> {
  readonly name = "password.login";
  readonly action = "auth.login.password";

  constructor(
    private readonly users: UserRepository,
    private readonly credentials: PasswordCredentialRepository,
    private readonly verifier: CredentialVerifier,
    private readonly sessionIssuer: SessionIssuer,
    private readonly actions: ActionRunner
  ) {}

  async start(input: PasswordLoginInput): Promise<AuthFlowResult> {
    const result = await this.actions.run(this.action, {
      flowId: input.flowId,
      subjectKey: emailSubject(this.action, input.email),
      metadata: { ...input.metadata, email: input.email },
      ...input.context
    }, async () => {
      const user = await this.users.findByEmail(input.email);
      if (!user) {
        throw new UnauthorizedError("Invalid credentials");
      }

      const credential = await this.credentials.findByUserId(user.id);
      const verification = credential
        ? await this.verifier.verify({
            user,
            credential,
            secret: input.password,
            context: input.context
          })
        : { valid: false };

      if (!verification.valid) {
        throw new UnauthorizedError("Invalid credentials");
      }

      return this.sessionIssuer.issue({ user, context: input.context });
    }, { consumeFlowOnSuccess: true });

    return result as AuthFlowResult;
  }
}

export class PasskeyLoginProvider implements AuthMethodProvider<PasskeyLoginStartInput> {
  readonly name = "passkey.login";
  readonly action = "auth.login.passkey";

  constructor(
    private readonly passkeys: PasskeyService,
    private readonly passkeyRepository: PasskeyRepository,
    private readonly flowManager: AuthFlowManager,
    private readonly sessionIssuer: SessionIssuer,
    private readonly actions: ActionRunner,
    private readonly challengeTtlMs = 1000 * 60 * 5
  ) {
    assertSessionTtlMs(challengeTtlMs);
  }

  async start(input: PasskeyLoginStartInput = {}): Promise<AuthFlowResult> {
    const result = await this.actions.run(this.action, {
      subjectKey: this.subjectKey(input),
      metadata: { ...input.metadata, method: this.name },
      ...input.context
    }, async () => {
      const challenge = randomBytes(32).toString("base64url");
      const now = new Date();
      const flow = await this.flowManager.create({
        action: this.action,
        subjectKey: this.subjectKey(input),
        challenges: [
          {
            type: "passkey",
            payload: { challenge }
          }
        ],
        context: {
          subjectKey: this.subjectKey(input),
          metadata: { ...input.metadata, method: this.name },
          ...input.context
        },
        expiresAt: new Date(now.getTime() + this.challengeTtlMs).toISOString(),
        conflictStrategy: "replace"
      });

      return {
        status: "challenge_required" as const,
        flowId: flow.id,
        challenges: flow.challenges,
        expiresAt: flow.expiresAt
      };
    });

    return result as AuthFlowResult;
  }

  async complete(input: AuthMethodCompleteInput): Promise<AuthFlowResult> {
    const payload = input.payload as Partial<PasskeyLoginCompleteInput> | undefined;
    if (!payload || typeof payload.flowId !== "string" || typeof payload.credentialId !== "string") {
      throw new UnauthorizedError("Invalid passkey login payload");
    }
    const flowId = payload.flowId;
    const credentialId = payload.credentialId;

    const result = await this.actions.run(this.action, {
      flowId,
      subjectKey: this.subjectKey(input),
      metadata: { ...input.metadata, method: this.name },
      ...input.context
    }, async () => {
      const flow = await this.flowManager.get(flowId);
      if (!flow || flow.action !== this.action || flow.subjectKey !== this.subjectKey(input)) {
        throw new UnauthorizedError("Invalid passkey login flow");
      }

      const challenge = flow.challenges.find((candidate) => candidate.type === "passkey");
      const expectedChallenge =
        challenge && "payload" in challenge
          ? (challenge.payload as { challenge?: string } | undefined)?.challenge
          : undefined;
      if (!expectedChallenge) {
        throw new UnauthorizedError("Invalid passkey login challenge");
      }

      const userId = await this.passkeys.verifyAssertion({
        credentialId,
        payload: payload.payload ?? payload,
        expectedChallenge,
        flowId: flow.id
      });

      if (!userId) {
        const updated = await this.flowManager.recordFailedAttempt(flow.id);
        throw new UnauthorizedError(updated ? "Invalid passkey assertion" : "Passkey login attempts exceeded");
      }

      const passkey = await this.passkeyRepository.findByCredentialId(credentialId);
      if (!passkey || passkey.userId !== userId) {
        throw new UnauthorizedError("Invalid passkey assertion");
      }

      await this.flowManager.completeChallenge({
        flowId: flow.id,
        challenge: {
          type: "passkey",
          completedAt: new Date().toISOString()
        }
      });
      await this.flowManager.consume(flow.id);

      return this.sessionIssuer.issue({
        subject: { type: "user", id: userId },
        context: input.context,
        metadata: { ...input.metadata, method: this.name, passkeyId: passkey.id }
      });
    });

    return result as AuthFlowResult;
  }

  private subjectKey(input: AuthMethodStartInput): string {
    return input.metadata?.subjectKey && typeof input.metadata.subjectKey === "string"
      ? input.metadata.subjectKey
      : `auth.login.passkey:ip:${input.context?.ipAddress ?? "unknown"}`;
  }
}

function emailSubject(action: string, email: string): string {
  return `${action}:email:${email.toLowerCase()}`;
}

function assertSessionTtlMs(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("session.ttlMs must be a positive safe integer");
  }
  return value;
}
