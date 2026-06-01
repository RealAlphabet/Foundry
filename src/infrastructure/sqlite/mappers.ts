import type {
  FoundationEvent,
  Notification,
  OAuthConnection,
  Session,
  TotpSecret,
  User
} from "../../core/types/index.js";

type UserRow = {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
};

type SessionRow = {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent: string | null;
  ip_address: string | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
};

type EventRow = {
  id: string;
  actor_id: string | null;
  type: string;
  payload_json: string;
  created_at: string;
};

type OAuthConnectionRow = {
  id: string;
  user_id: string;
  provider: string;
  provider_user_id: string;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  scopes_json: string;
  created_at: string;
};

type TotpSecretRow = {
  user_id: string;
  secret_encrypted: string;
  enabled_at: string;
};

type NotificationRow = {
  id: string;
  user_id: string | null;
  channel: string;
  subject: string | null;
  payload_json: string;
  created_at: string;
  sent_at: string | null;
};

export function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function mapSession(row: SessionRow): Session {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    userAgent: row.user_agent ?? undefined,
    ipAddress: row.ip_address ?? undefined,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at ?? undefined
  };
}

export function mapEvent(row: EventRow): FoundationEvent {
  return {
    id: row.id,
    actorId: row.actor_id ?? undefined,
    type: row.type,
    payload: JSON.parse(row.payload_json) as unknown,
    createdAt: row.created_at
  };
}

export function mapOAuthConnection(row: OAuthConnectionRow): OAuthConnection {
  return {
    id: row.id,
    userId: row.user_id,
    provider: row.provider,
    providerUserId: row.provider_user_id,
    accessTokenEncrypted: row.access_token_encrypted,
    refreshTokenEncrypted: row.refresh_token_encrypted ?? undefined,
    scopes: JSON.parse(row.scopes_json) as string[],
    createdAt: row.created_at
  };
}

export function mapTotpSecret(row: TotpSecretRow): TotpSecret {
  return {
    userId: row.user_id,
    secretEncrypted: row.secret_encrypted,
    enabledAt: row.enabled_at
  };
}

export function mapNotification(row: NotificationRow): Notification {
  return {
    id: row.id,
    userId: row.user_id ?? undefined,
    channel: row.channel,
    subject: row.subject ?? undefined,
    payload: JSON.parse(row.payload_json) as unknown,
    createdAt: row.created_at,
    sentAt: row.sent_at ?? undefined
  };
}
