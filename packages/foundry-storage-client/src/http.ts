export interface FoundryStorageClientOptions {
  baseUrl: string;
  token?: string;
  fetch?: typeof fetch;
}

export class StorageHttpClient {
  private token?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(options: FoundryStorageClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.token = options.token;
    this.fetchImpl = options.fetch ?? fetch;
  }

  setToken(token: string | undefined): void {
    this.token = token;
  }

  resolveUrl(url: string): string {
    return new URL(url, `${this.baseUrl}/`).toString();
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("accept", "application/json");
    if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    if (this.token) headers.set("authorization", `Bearer ${this.token}`);
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers });
    if (!response.ok) {
      throw new Error(`Storage request failed with status ${response.status}`);
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }

  async upload(uploadUrl: string, body: BodyInit, init: RequestInit = {}): Promise<void> {
    const response = await this.fetchImpl(this.resolveUrl(uploadUrl), { ...init, body });
    if (!response.ok) {
      throw new Error(`Storage provider upload failed with status ${response.status}`);
    }
  }
}
