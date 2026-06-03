import { randomBytes } from "node:crypto";
import type { ActionRunner } from "foundation-core";
import type { AuthFlowManager } from "../security/index.js";
import { UnauthorizedError } from "./errors.js";
import type { PasskeyRepository } from "./repositories.js";
import type { PasskeyService } from "./passkey-service.js";
import { assertSessionTtlMs } from "./session-issuer.js";
import type {
  AuthFlowResult,
  AuthMethodCompleteInput,
  AuthMethodProvider,
  AuthMethodStartInput,
  PasskeyLoginCompleteInput,
  PasskeyLoginStartInput,
  SessionIssuer
} from "./auth-extensibility-types.js";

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
    const result = await this.actions.run(
      this.action,
      {
        subjectKey: this.subjectKey(input),
        metadata: { ...input.metadata, method: this.name },
        ...input.context
      },
      async () => {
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
      }
    );

    return result as AuthFlowResult;
  }

  async complete(input: AuthMethodCompleteInput): Promise<AuthFlowResult> {
    const payload = input.payload as Partial<PasskeyLoginCompleteInput> | undefined;
    if (!payload || typeof payload.flowId !== "string" || typeof payload.credentialId !== "string") {
      throw new UnauthorizedError("Invalid passkey login payload");
    }
    const flowId = payload.flowId;
    const credentialId = payload.credentialId;

    const result = await this.actions.run(
      this.action,
      {
        flowId,
        subjectKey: this.subjectKey(input),
        metadata: { ...input.metadata, method: this.name },
        ...input.context
      },
      async () => {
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
      }
    );

    return result as AuthFlowResult;
  }

  private subjectKey(input: AuthMethodStartInput): string {
    return input.metadata?.subjectKey && typeof input.metadata.subjectKey === "string"
      ? input.metadata.subjectKey
      : `auth.login.passkey:ip:${input.context?.ipAddress ?? "unknown"}`;
  }
}
