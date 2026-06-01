# OAuth

Providers MVP :

* Google
* Discord

Architecture extensible.

Utiliser un pattern Strategy.

```ts
interface OAuthProviderStrategy {
  provider: string;

  getAuthorizationUrl(...)

  exchangeCodeForTokens(...)

  refreshTokens(...)

  getUserInfo(...)
}
```

Implémentations :

```ts
GoogleOAuthStrategy
DiscordOAuthStrategy
```

Registry :

```ts
OAuthProviderRegistry
```

Exemple :

```ts
const strategy = registry.get("google");
```

Connexion stockée :

```ts
OAuthConnection {
  id

  userId

  provider

  providerUserId

  accessTokenEncrypted
  refreshTokenEncrypted

  scopes

  createdAt
}
```

Les tokens doivent être chiffrés via AES-256-GCM.
