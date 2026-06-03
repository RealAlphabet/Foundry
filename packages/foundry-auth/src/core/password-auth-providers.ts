import { ConflictError, type ActionRunner } from "foundation-core";
import { assertPasswordPolicy, type PasswordPolicy } from "../security/index.js";
import { UnauthorizedError } from "./errors.js";
import type { EventBus } from "./event-bus.js";
import type { PasswordHasher } from "./ports.js";
import type { PasswordCredentialRepository, UserRepository } from "./repositories.js";
import type {
  AuthFlowResult,
  AuthMethodProvider,
  CredentialVerifier,
  PasswordLoginInput,
  PasswordRegisterInput,
  SessionIssuer
} from "./auth-extensibility-types.js";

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
    const result = await this.actions.run(
      this.action,
      {
        flowId: input.flowId,
        subjectKey: emailSubject(this.action, input.email),
        metadata: { ...input.metadata, email: input.email },
        ...input.context
      },
      async () => {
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
      },
      { consumeFlowOnSuccess: true }
    );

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
    const result = await this.actions.run(
      this.action,
      {
        flowId: input.flowId,
        subjectKey: emailSubject(this.action, input.email),
        metadata: { ...input.metadata, email: input.email },
        ...input.context
      },
      async () => {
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
      },
      { consumeFlowOnSuccess: true }
    );

    return result as AuthFlowResult;
  }
}

function emailSubject(action: string, email: string): string {
  return `${action}:email:${email.toLowerCase()}`;
}
