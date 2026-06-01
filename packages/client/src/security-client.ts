import type { FoundationHttpClient } from "./http.js";
import type {
  BackupCodeMetadata,
  PublicPasskey,
  RegenerateBackupCodesResponse,
  RegisterPasskeyInput
} from "./types.js";

export class SecurityClient {
  constructor(private readonly http: FoundationHttpClient) {}

  async totpStatus(): Promise<{ enabled: boolean }> {
    return this.http.request("/security/totp");
  }

  backupCodes = {
    metadata: async (): Promise<BackupCodeMetadata> => {
      return this.http.request("/security/backup-codes");
    },
    regenerate: async (): Promise<RegenerateBackupCodesResponse> => {
      return this.http.request("/security/backup-codes/regenerate", {
        method: "POST"
      });
    }
  };

  passkeys = {
    list: async (): Promise<PublicPasskey[]> => {
      const response = await this.http.request<{ passkeys: PublicPasskey[] }>("/security/passkeys");
      return response.passkeys;
    },
    register: async (input: RegisterPasskeyInput): Promise<PublicPasskey> => {
      const response = await this.http.request<{ passkey: PublicPasskey }>("/security/passkeys", {
        method: "POST",
        body: JSON.stringify(input)
      });
      return response.passkey;
    },
    delete: async (id: string): Promise<void> => {
      await this.http.request(`/security/passkeys/${id}`, {
        method: "DELETE"
      });
    }
  };
}
