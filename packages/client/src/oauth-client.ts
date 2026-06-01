import type { FoundationHttpClient } from "./http.js";
import type { OAuthConnection } from "./types.js";

export class OAuthClient {
  constructor(private readonly http: FoundationHttpClient) {}

  async connect(provider: string, redirectUri: string, scopes?: string[]): Promise<{ authorizationUrl: string; state: string }> {
    const query = new URLSearchParams({ redirectUri });
    if (scopes?.length) {
      query.set("scopes", scopes.join(" "));
    }
    return this.http.request(`/oauth/${provider}/authorize?${query.toString()}`);
  }

  async complete(provider: string, code: string, redirectUri: string): Promise<OAuthConnection> {
    const response = await this.http.request<{ connection: OAuthConnection }>(
      `/oauth/${provider}/callback`,
      {
        method: "POST",
        body: JSON.stringify({ code, redirectUri })
      }
    );
    return response.connection;
  }

  async list(): Promise<OAuthConnection[]> {
    const response = await this.http.request<{ connections: OAuthConnection[] }>("/oauth/connections");
    return response.connections;
  }

  disconnect(id: string): Promise<void> {
    return this.http.request(`/oauth/connections/${id}`, { method: "DELETE" });
  }
}
