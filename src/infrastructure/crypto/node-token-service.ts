import { createHash, randomBytes } from "node:crypto";
import type { TokenService } from "../../core/services/index.js";

export class NodeTokenService implements TokenService {
  async issue(bytes = 32): Promise<{ token: string; tokenHash: string }> {
    const token = randomBytes(bytes).toString("base64url");
    return {
      token,
      tokenHash: await this.hash(token)
    };
  }

  async hash(token: string): Promise<string> {
    return createHash("sha256").update(token).digest("hex");
  }
}
