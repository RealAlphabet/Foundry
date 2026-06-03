import type { FoundationHttpClient } from "./http.js";
import type { AuthResponse, OAuthAuthorizationStart, OAuthConnection } from "./types.js";

export class OAuthClient {
  constructor(
    private readonly http: FoundationHttpClient,
    private readonly basePath = "/oauth2"
  ) {}

  async connect(providerKey: string, redirectUri: string, scopes?: string[]): Promise<OAuthAuthorizationStart> {
    const query = new URLSearchParams({ redirectUri });
    if (scopes?.length) {
      query.set("scopes", scopes.join(" "));
    }
    return this.http.request(`${this.basePath}/${providerKey}/authorize?${query.toString()}`);
  }

  async complete(providerKey: string, code: string, state: string, redirectUri: string): Promise<OAuthConnection> {
    const response = await this.http.request<{ connection: OAuthConnection }>(
      `${this.basePath}/${providerKey}/callback`,
      {
        method: "POST",
        body: JSON.stringify({ code, state, redirectUri })
      }
    );
    return response.connection;
  }

  async startLogin(providerKey: string, redirectUri: string, scopes?: string[]): Promise<OAuthAuthorizationStart> {
    const query = new URLSearchParams({ redirectUri });
    if (scopes?.length) {
      query.set("scopes", scopes.join(" "));
    }
    return this.http.request(`${this.basePath}/${providerKey}/login/authorize?${query.toString()}`);
  }

  completeLogin(providerKey: string, code: string, state: string, redirectUri: string): Promise<AuthResponse> {
    return this.http.request(`${this.basePath}/${providerKey}/login/callback`, {
      method: "POST",
      body: JSON.stringify({ code, state, redirectUri })
    });
  }

  async list(): Promise<OAuthConnection[]> {
    const response = await this.http.request<{ connections: OAuthConnection[] }>(`${this.basePath}/connections`);
    return response.connections;
  }

  disconnect(id: string): Promise<void> {
    return this.http.request(`${this.basePath}/connections/${id}`, { method: "DELETE" });
  }
}
