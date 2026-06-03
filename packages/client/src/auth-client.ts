import type { FoundationHttpClient } from "./http.js";
import type {
  AuthFlowResponse,
  AuthResponse,
  ClientSession,
  ClientUser,
  CompletePasskeyLoginInput,
  CompleteChallengeInput,
  CompleteChallengeResponse
} from "./types.js";

export class AuthClient {
  constructor(private readonly http: FoundationHttpClient) {}

  async register(input: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    avatarUrl?: string;
    flowId?: string;
  }): Promise<AuthFlowResponse> {
    const response = await this.http.request<AuthFlowResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input)
    }, {
      allowErrorStatuses: [403, 429]
    });
    this.setTokenIfAuthenticated(response);
    return response;
  }

  async login(
    email: string,
    password: string,
    options: { flowId?: string } = {}
  ): Promise<AuthFlowResponse> {
    const response = await this.http.request<AuthFlowResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, flowId: options.flowId })
    }, {
      allowErrorStatuses: [403, 429]
    });
    this.setTokenIfAuthenticated(response);
    return response;
  }

  async startPasskeyLogin(): Promise<AuthFlowResponse> {
    const response = await this.http.request<AuthFlowResponse>("/auth/login/passkey/start", {
      method: "POST"
    }, {
      allowErrorStatuses: [403, 429]
    });
    this.setTokenIfAuthenticated(response);
    return response;
  }

  async completePasskeyLogin(input: CompletePasskeyLoginInput): Promise<AuthFlowResponse> {
    const response = await this.http.request<AuthFlowResponse>("/auth/login/passkey/complete", {
      method: "POST",
      body: JSON.stringify(input)
    }, {
      allowErrorStatuses: [403, 429]
    });
    this.setTokenIfAuthenticated(response);
    return response;
  }

  completeChallenge(
    flowId: string,
    input: CompleteChallengeInput
  ): Promise<CompleteChallengeResponse> {
    return this.http.request(`/auth/challenges/${flowId}/complete`, {
      method: "POST",
      body: JSON.stringify(input)
    }, {
      allowErrorStatuses: [403, 429]
    });
  }

  async logout(): Promise<void> {
    await this.http.request<{ session: ClientSession }>("/auth/logout", {
      method: "POST"
    });
    this.http.setToken(undefined);
  }

  me(): Promise<{ user: ClientUser; session: ClientSession }> {
    return this.http.request("/auth/me");
  }

  private setTokenIfAuthenticated(response: AuthFlowResponse): void {
    if (response.status === "authenticated") {
      this.http.setToken(response.token);
    }
  }
}
