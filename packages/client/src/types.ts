export interface FoundationClientOptions {
  baseUrl: string;
  token?: string;
  fetch?: typeof fetch;
}

export interface ClientUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientSession {
  id: string;
  userId: string;
  userAgent?: string;
  ipAddress?: string;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
}

export interface AuthResponse {
  user: ClientUser;
  session: ClientSession;
  token: string;
}

export interface OAuthConnection {
  id: string;
  userId: string;
  provider: string;
  providerUserId: string;
  scopes: string[];
  createdAt: string;
}
