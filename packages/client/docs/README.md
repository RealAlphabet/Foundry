# Client Identity

Le SDK HTTP `@foundation/client` permet a une application web, mobile ou serveur de consommer les routes du preset Identity sans reecrire les appels Auth/OAuth2.

## Creation Du Client

```ts
import { FoundationClient } from "@foundation/client";

export const foundry = new FoundationClient({
  baseUrl: "http://localhost:3000"
});
```

Si Identity est monte sous `/foundry` :

```ts
export const foundry = new FoundationClient({
  baseUrl: "http://localhost:4000/foundry"
});
```

## Register Et Login

```ts
const registered = await foundry.auth.register({
  email: "ada@example.com",
  username: "ada",
  displayName: "Ada Lovelace",
  password: "correct horse battery staple"
});

const loggedIn = await foundry.auth.login(
  "ada@example.com",
  "correct horse battery staple"
);
```

Le client conserve le token en memoire apres `register` ou `login`.

## Restaurer Une Session

```ts
const token = localStorage.getItem("foundry_token");

if (token) {
  foundry.setToken(token);
}

const me = await foundry.auth.me();
```

## Challenges

```ts
const result = await foundry.auth.login(email, password);

if (result.status === "challenge_required") {
  await foundry.auth.completeChallenge(result.flowId, {
    type: "captcha",
    provider: "turnstile",
    token
  });

  await foundry.auth.login(email, password, {
    flowId: result.flowId
  });
}
```

## OAuth2

`foundry.oauth2` cible les routes `/oauth2`.

```ts
const started = await foundry.oauth2.startLogin(
  "discord-login",
  "http://localhost:5173/oauth2/discord-login/callback"
);

sessionStorage.setItem("oauth_login_state", started.state);
window.location.href = started.authorizationUrl;
```

```ts
const params = new URLSearchParams(window.location.search);
const expectedState = sessionStorage.getItem("oauth_login_state");

if (params.get("state") !== expectedState) {
  throw new Error("Invalid OAuth state");
}

const auth = await foundry.oauth2.completeLogin(
  "discord-login",
  params.get("code")!,
  expectedState!,
  "http://localhost:5173/oauth2/discord-login/callback"
);
```

Le parametre `providerKey` identifie l'instance OAuth2 configuree, par exemple `discord-login` ou `discord-community`.

## Sessions

```ts
const sessions = await foundry.sessions.list();
await foundry.sessions.revoke(sessionId);
await foundry.auth.logout();
```

## Backup Codes Et Passkeys

```ts
const metadata = await foundry.security.backupCodes.metadata();
const regenerated = await foundry.security.backupCodes.regenerate();
```

Les backup codes regeneres sont affichables une seule fois.

```ts
const passkeys = await foundry.security.passkeys.list();
await foundry.security.passkeys.delete(passkeyId);
```

La verification WebAuthn concrete est fournie cote serveur par `foundry-auth` :

```ts
import { SimpleWebAuthnPasskeyAssertionVerifier } from "foundry-auth";

const assertionVerifier = new SimpleWebAuthnPasskeyAssertionVerifier({
  expectedOrigin: "https://app.example.com",
  expectedRPID: "example.com",
  requireUserVerification: true
});
```

`@simplewebauthn/server` reste une peer dependency optionnelle a installer par le projet consommateur.
