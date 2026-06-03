import type { PasswordHasher } from "./ports.js";
import type {
  CredentialVerifier,
  CredentialVerifyInput,
  CredentialVerifyResult
} from "./auth-extensibility-types.js";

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
