import { authenticator } from "otplib";
import type { TotpProvider } from "../../core/index.js";

export class OtplibTotpProvider implements TotpProvider {
  async createSecret(label: string): Promise<{ secret: string; otpauthUrl: string }> {
    const secret = authenticator.generateSecret();
    return {
      secret,
      otpauthUrl: authenticator.keyuri(label, "Foundry", secret)
    };
  }

  async verify(secret: string, code: string): Promise<boolean> {
    return authenticator.verify({ token: code, secret });
  }
}
