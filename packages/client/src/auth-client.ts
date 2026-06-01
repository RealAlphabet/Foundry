import type { FoundationHttpClient } from "./http.js";
import type { AuthResponse, ClientSession, ClientUser } from "./types.js";

export class AuthClient {
  constructor(private readonly http: FoundationHttpClient) {}

  async register(input: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    avatarUrl?: string;
  }): Promise<AuthResponse> {
    const response = await this.http.request<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input)
    });
    this.http.setToken(response.token);
    return response;
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    const response = await this.http.request<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    this.http.setToken(response.token);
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
}
