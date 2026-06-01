import type { FoundationHttpClient } from "./http.js";
import type { ClientSession } from "./types.js";

export class SessionsClient {
  constructor(private readonly http: FoundationHttpClient) {}

  async list(): Promise<ClientSession[]> {
    const response = await this.http.request<{ sessions: ClientSession[] }>("/sessions");
    return response.sessions;
  }

  async revoke(id: string): Promise<ClientSession> {
    const response = await this.http.request<{ session: ClientSession }>(`/sessions/${id}`, {
      method: "DELETE"
    });
    return response.session;
  }
}
