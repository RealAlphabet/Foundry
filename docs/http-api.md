# API HTTP

Toutes les routes protegee utilisent :

```txt
Authorization: Bearer <token>
```

Les exemples ci-dessous supposent :

```txt
BASE_URL=http://localhost:3000
```

## Health

```txt
GET /health
```

Reponse :

```json
{
  "ok": true
}
```

## Register

```txt
POST /auth/register
```

Body :

```json
{
  "email": "ada@example.com",
  "username": "ada",
  "displayName": "Ada Lovelace",
  "password": "correct horse battery staple"
}
```

Reponse :

```json
{
  "status": "authenticated",
  "user": {
    "id": "uuid",
    "email": "ada@example.com",
    "username": "ada",
    "displayName": "Ada Lovelace",
    "createdAt": "2026-06-01T18:00:00.000Z",
    "updatedAt": "2026-06-01T18:00:00.000Z"
  },
  "session": {
    "id": "uuid",
    "userId": "uuid",
    "createdAt": "2026-06-01T18:00:00.000Z",
    "expiresAt": "2026-07-01T18:00:00.000Z"
  },
  "token": "plain-session-token-returned-once"
}
```

Le token est retourne une seule fois. En base, seul son hash est conserve.

## Login

```txt
POST /auth/login
```

Body :

```json
{
  "email": "ada@example.com",
  "password": "correct horse battery staple"
}
```

Reponse : meme forme que `register`.

Si une policy demande une etape client :

```json
{
  "status": "challenge_required",
  "flowId": "uuid",
  "challenges": [
    {
      "type": "captcha",
      "provider": "turnstile",
      "siteKey": "..."
    }
  ],
  "expiresAt": "2026-06-01T18:05:00.000Z"
}
```

Si une policy bloque la requete :

```json
{
  "status": "blocked",
  "reason": "rate_limited",
  "message": "Too many attempts",
  "retryAfterSeconds": 60
}
```

## Me

```txt
GET /auth/me
Authorization: Bearer <token>
```

Reponse :

```json
{
  "user": {},
  "session": {}
}
```

## Logout

```txt
POST /auth/logout
Authorization: Bearer <token>
```

Reponse :

```json
{
  "session": {}
}
```

## Sessions

Lister les sessions :

```txt
GET /sessions
Authorization: Bearer <token>
```

Revoquer une session :

```txt
DELETE /sessions/:id
Authorization: Bearer <token>
```

Un utilisateur ne peut revoquer que ses propres sessions.

## OAuth

Demarrer le flow :

```txt
GET /oauth/:provider/authorize?redirectUri=http://localhost:5173/oauth/google/callback
Authorization: Bearer <token>
```

Providers MVP :

- `google`
- `discord`

Reponse :

```json
{
  "authorizationUrl": "https://accounts.google.com/...",
  "state": "random-state"
}
```

Le client doit conserver et verifier `state` au retour du provider.

Finaliser le flow :

```txt
POST /oauth/:provider/callback
Authorization: Bearer <token>
```

Body :

```json
{
  "code": "provider-code",
  "redirectUri": "http://localhost:5173/oauth/google/callback"
}
```

Lister les connexions :

```txt
GET /oauth/connections
Authorization: Bearer <token>
```

Supprimer une connexion :

```txt
DELETE /oauth/connections/:id
Authorization: Bearer <token>
```

Les tokens OAuth sont chiffres avec AES-256-GCM avant stockage.

## TOTP

Demarrer la configuration :

```txt
POST /totp/setup
Authorization: Bearer <token>
```

Reponse :

```json
{
  "secret": "base32-secret",
  "otpauthUrl": "otpauth://totp/..."
}
```

Verifier un code :

```txt
POST /totp/verify
Authorization: Bearer <token>
```

Body :

```json
{
  "code": "123456"
}
```

Desactiver TOTP :

```txt
DELETE /totp
Authorization: Bearer <token>
```

## Events

Lister les evenements :

```txt
GET /events
Authorization: Bearer <token>
```

Filtres disponibles :

```txt
GET /events?type=user.created&limit=50&cursor=2026-06-01T18:00:00.000Z
```

Les evenements sont persistants. Ce n'est pas un systeme d'event sourcing.

Types standards :

- `user.created`
- `user.updated`
- `session.created`
- `session.revoked`
- `oauth.connected`
- `oauth.disconnected`
- `totp.enabled`
- `totp.disabled`

## Format d'erreur

```json
{
  "error": {
    "code": "validation_error",
    "message": "Invalid request"
  }
}
```

Codes courants :

- `validation_error`
- `unauthorized`
- `not_found`
- `conflict`
- `internal_error`
