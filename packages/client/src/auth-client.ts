import type { FoundationHttpClient } from "./http.js";
import type { AuthFlowResponse, AuthResponse, ClientSession, ClientUser } from "./types.js";

export class AuthClient {
  constructor(private readonly http: FoundationHttpClient) {}

  async register(input: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    avatarUrl?: string;
  }): Promise<AuthFlowResponse> {
    const response = await this.http.request<AuthFlowResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input)
    });
    this.setTokenIfAuthenticated(response);
    return response;
  }

  async login(email: string, password: string): Promise<AuthFlowResponse> {
    const response = await this.http.request<AuthFlowResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    this.setTokenIfAuthenticated(response);
    return response;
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
