import { AuthClient } from "./auth-client.js";
import { FoundationHttpClient } from "./http.js";
import { OAuthClient } from "./oauth-client.js";
import { SecurityClient } from "./security-client.js";
import { SessionsClient } from "./sessions-client.js";
import type { FoundationClientOptions } from "./types.js";

export class FoundationClient {
  readonly auth: AuthClient;
  readonly oauth: OAuthClient;
  readonly oauth2: OAuthClient;
  readonly sessions: SessionsClient;
  readonly security: SecurityClient;

  private readonly http: FoundationHttpClient;

  constructor(options: FoundationClientOptions) {
    this.http = new FoundationHttpClient(options);
    this.auth = new AuthClient(this.http);
    this.oauth = new OAuthClient(this.http);
    this.oauth2 = new OAuthClient(this.http, "/oauth2");
    this.sessions = new SessionsClient(this.http);
    this.security = new SecurityClient(this.http);
  }

  setToken(token: string | undefined): void {
    this.http.setToken(token);
  }

  getToken(): string | undefined {
    return this.http.getToken();
  }
}
