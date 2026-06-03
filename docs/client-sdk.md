# SDK client

Le SDK officiel s'appelle `@foundation/client`.

Il permet a une application web, mobile ou serveur de consommer Foundation Core sans reecrire les appels HTTP d'authentification.

## Creation du client

```ts
import { FoundationClient } from "@foundation/client";

export const foundation = new FoundationClient({
  baseUrl: "http://localhost:3000"
});
```

Si Foundation Core est monte sous `/foundation` dans votre API :

```ts
export const foundation = new FoundationClient({
  baseUrl: "http://localhost:4000/foundation"
});
```

## Register

```ts
const result = await foundation.auth.register({
  email: "ada@example.com",
  username: "ada",
  displayName: "Ada Lovelace",
  password: "correct horse battery staple"
});

if (result.status === "authenticated") {
  console.log(result.user);
  console.log(result.session);
  console.log(result.token);
}
```

Le SDK conserve le token en memoire apres `register`.

## Login

```ts
const result = await foundation.auth.login(
  "ada@example.com",
  "correct horse battery staple"
);

if (result.status === "authenticated") {
  localStorage.setItem("foundation_token", result.token);
}

if (result.status === "challenge_required") {
  console.log(result.flowId, result.challenges);
}

if (result.status === "blocked") {
  console.log(result.reason, result.retryAfterSeconds);
}
```

Le SDK conserve aussi le token en memoire apres `login`.

## Restaurer une session au chargement

```ts
const token = localStorage.getItem("foundation_token");

if (token) {
  foundation.setToken(token);
}

const me = await foundation.auth.me();
```

Le MVP utilise un token de session bearer. Le refresh token applicatif n'est pas encore expose par l'API actuelle.

## Logout

```ts
await foundation.auth.logout();
localStorage.removeItem("foundation_token");
```

Le logout revoque la session courante et vide le token en memoire dans le SDK.

## Sessions

Lister les sessions :

```ts
const sessions = await foundation.sessions.list();
```

Revoquer une session :

```ts
await foundation.sessions.revoke(sessionId);
```

Une application peut afficher les sessions avec :

- date de creation ;
- date d'expiration ;
- user agent ;
- adresse IP ;
- statut revoque ou actif.

## OAuth

`foundation.oauth2` cible le module OAuth2 monte sur `/oauth2`.

Demarrer une connexion Google :

```ts
const { authorizationUrl, state, expiresAt } = await foundation.oauth2.connect(
  "google",
  "http://localhost:5173/oauth2/google/callback"
);

sessionStorage.setItem("oauth_state", state);
sessionStorage.setItem("oauth_state_expires_at", expiresAt);
window.location.href = authorizationUrl;
```

Finaliser la connexion apres callback :

```ts
const params = new URLSearchParams(window.location.search);

const expectedState = sessionStorage.getItem("oauth_state");
if (params.get("state") !== expectedState) {
  throw new Error("Invalid OAuth state");
}

const connection = await foundation.oauth2.complete(
  "google",
  params.get("code")!,
  expectedState,
  "http://localhost:5173/oauth2/google/callback"
);
```

Demarrer un login OAuth2 :

```ts
const started = await foundation.oauth2.startLogin(
  "google",
  "http://localhost:5173/oauth2/google/login/callback"
);

sessionStorage.setItem("oauth_login_state", started.state);
window.location.href = started.authorizationUrl;
```

Finaliser le login OAuth2 :

```ts
const loginState = sessionStorage.getItem("oauth_login_state");
if (params.get("state") !== loginState) {
  throw new Error("Invalid OAuth state");
}

const auth = await foundation.oauth2.completeLogin(
  "google",
  params.get("code")!,
  loginState,
  "http://localhost:5173/oauth2/google/login/callback"
);
```

Lister les connexions OAuth :

```ts
const connections = await foundation.oauth2.list();
```

Supprimer une connexion :

```ts
await foundation.oauth2.disconnect(connectionId);
```

## Vue

Le package `@foundation/vue` fournit des composables.

Dans le composant racine :

```ts
import { FoundationClient } from "@foundation/client";
import { provideFoundation } from "@foundation/vue";

const client = new FoundationClient({
  baseUrl: "http://localhost:3000"
});

provideFoundation(client);
```

Dans un composant enfant :

```ts
import { useAuthenticated, useFoundation, useSession } from "@foundation/vue";

const { user, refresh } = useFoundation();
const session = useSession();
const authenticated = useAuthenticated();

await refresh();
```

## Gestion des erreurs

Les erreurs HTTP Foundation Core ont cette forme :

```json
{
  "error": {
    "code": "unauthorized",
    "message": "Unauthorized"
  }
}
```

Le SDK transforme les reponses non-2xx en `Error`. L'application peut afficher `error.message`.

## Backup codes et passkeys

Backup codes :

```ts
const metadata = await foundation.security.backupCodes.metadata();
const regenerated = await foundation.security.backupCodes.regenerate();
```

Les codes de `regenerated.codes` sont affichables une seule fois.

Passkeys :

```ts
const started = await foundation.auth.startPasskeyLogin();
await foundation.auth.completePasskeyLogin({
  flowId: started.flowId,
  credentialId: "...",
  payload: webauthnAssertion
});

const passkeys = await foundation.security.passkeys.list();

await foundation.security.passkeys.register({
  credentialId: "...",
  name: "MacBook Pro",
  publicKey: "...",
  transports: ["internal"]
});

await foundation.security.passkeys.delete(passkeyId);
```

La verification WebAuthn concrete est fournie par un `PasskeyAssertionVerifier` cote serveur.

Foundation Core fournit un adapter optionnel :

```ts
import { SimpleWebAuthnPasskeyAssertionVerifier } from "foundation-core";

const assertionVerifier = new SimpleWebAuthnPasskeyAssertionVerifier({
  expectedOrigin: "https://app.example.com",
  expectedRPID: "example.com",
  requireUserVerification: true
});
```

Il utilise `@simplewebauthn/server`, qui reste une peer dependency optionnelle a installer dans le projet consommateur.
