# SDK

Le projet doit fournir une librairie client officielle.

Nom provisoire :

```txt
@foundation/client
```

Objectif :

Permettre à un projet de consommer Foundation Core sans gérer manuellement :

* tokens
* refresh
* sessions
* OAuth

Exemple :

```ts
const client = new FoundationClient({
  baseUrl: API_URL
});
```

Authentification :

```ts
await client.auth.login(email, password);

await client.auth.logout();

await client.auth.register(...);

const me = await client.auth.me();
```

OAuth :

```ts
await client.oauth2.connect("google");

await client.oauth2.connect("discord");

const connections =
  await client.oauth2.list();
```

Sessions :

```ts
await client.sessions.list();

await client.sessions.revoke(id);
```

## Vue

Prévoir un package Vue.

Exemples :

```ts
const { user } = useFoundation();

const session = useSession();

const authenticated =
  useAuthenticated();
```

Middleware Express :

```ts
requireAuth()

optionalAuth()
```

Le middleware doit injecter :

```ts
req.user

req.session
```
