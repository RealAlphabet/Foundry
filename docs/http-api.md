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

## Login Passkey

Demarrer le challenge serveur :

```txt
POST /auth/login/passkey/start
```

Reponse :

```json
{
  "status": "challenge_required",
  "flowId": "uuid",
  "challenges": [
    {
      "type": "passkey",
      "payload": {
        "challenge": "server-generated-challenge"
      }
    }
  ],
  "expiresAt": "2026-06-01T18:05:00.000Z"
}
```

Completer avec l'assertion WebAuthn :

```txt
POST /auth/login/passkey/complete
```

```json
{
  "flowId": "uuid",
  "credentialId": "credential-id",
  "payload": {
    "id": "credential-id",
    "response": {}
  }
}
```

La reponse authentifiee a la meme forme que `POST /auth/login`.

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

## OAuth2

Demarrer le flow :

```txt
GET /oauth2/:providerKey/authorize?redirectUri=http://localhost:5173/oauth2/google/callback
Authorization: Bearer <token>
```

`providerKey` est l'instance OAuth2 configuree, par exemple :

- `google`
- `discord`
- `discord-login`
- `discord-community`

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
POST /oauth2/:providerKey/callback
Authorization: Bearer <token>
```

Body :

```json
{
  "code": "provider-code",
  "state": "state-returned-by-authorize",
  "redirectUri": "http://localhost:5173/oauth2/google/callback"
}
```

Lister les connexions :

```txt
GET /oauth2/connections
Authorization: Bearer <token>
```

Supprimer une connexion :

```txt
DELETE /oauth2/connections/:id
Authorization: Bearer <token>
```

Les tokens OAuth sont chiffres avec AES-256-GCM avant stockage.
Une connexion stocke aussi `providerType`, `providerKey`, `providerUserId` et `loginEnabled`.

Login OAuth2 sur une connexion deja liee :

```txt
GET /oauth2/:providerKey/login/authorize?redirectUri=http://localhost:5173/oauth2/google/login/callback
```

```txt
POST /oauth2/:providerKey/login/callback
```

Body :

```json
{
  "code": "provider-code",
  "state": "state-returned-by-authorize",
  "redirectUri": "http://localhost:5173/oauth2/google/login/callback"
}
```

Le login OAuth2 passe par `oauth2.login.complete`, exige `loginEnabled === true`, applique les policies configurees, puis delegue l'emission de session a `foundry-auth`.

## TOTP

Etat TOTP :

```txt
GET /security/totp
Authorization: Bearer <token>
```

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

La desactivation echoue si des passkeys ou backup codes actifs existent.

## Backup codes

Metadata :

```txt
GET /security/backup-codes
Authorization: Bearer <token>
```

Reponse :

```json
{
  "remaining": 8,
  "createdAt": "2026-06-01T18:00:00.000Z",
  "lastUsedAt": "2026-06-01T18:10:00.000Z"
}
```

Regeneration :

```txt
POST /security/backup-codes/regenerate
Authorization: Bearer <token>
```

Les codes sont retournes une seule fois.

```json
{
  "codes": ["ABCD-EFGH-IJKL-MNOP"],
  "metadata": {
    "remaining": 10
  }
}
```

## Passkeys

Lister :

```txt
GET /security/passkeys
Authorization: Bearer <token>
```

Ajouter :

```txt
POST /security/passkeys
Authorization: Bearer <token>
```

Body MVP :

```json
{
  "credentialId": "...",
  "name": "MacBook Pro",
  "publicKey": "...",
  "counter": 0,
  "transports": ["internal"]
}
```

Supprimer :

```txt
DELETE /security/passkeys/:id
Authorization: Bearer <token>
```

`foundry-auth` stocke les passkeys et expose un port injectable pour verifier les assertions WebAuthn.

Avec l'adapter optionnel SimpleWebAuthn :

```ts
import {
  SimpleWebAuthnPasskeyAssertionVerifier,
  createAuthModule
} from "foundry-auth";

const auth = createAuthModule({
  encryptionKey,
  passkeys: {
    assertionVerifier: new SimpleWebAuthnPasskeyAssertionVerifier({
      expectedOrigin: "https://app.example.com",
      expectedRPID: "example.com",
      requireUserVerification: true
    })
  }
});
```

Installez le peer optionnel dans votre projet :

```bash
npm install @simplewebauthn/server
```

Le verifier est appele uniquement pendant `completeChallenge`. Les checks de securite comme rate limit, captcha ou concurrence de flow restent executes avant la verification WebAuthn.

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
