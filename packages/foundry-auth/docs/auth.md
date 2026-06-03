# Auth

`foundry-auth` est le module qui possede les primitives d'authentification.

Il ne vit plus dans `foundation-core`.

## Primitives

```ts
User {
  id
  email
  username
  displayName
  avatarUrl
  createdAt
  updatedAt
}
```

```ts
Session {
  id
  userId
  tokenHash
  userAgent
  ipAddress
  createdAt
  expiresAt
  revokedAt
}
```

Le module gere aussi :

- password credentials ;
- TOTP ;
- backup codes ;
- passkeys ;
- auth flows ;
- security challenges ;
- auth method providers.

## Session TTL

La duree de session est configurable :

```ts
createAuthModule({
  encryptionKey,
  session: {
    ttlMs: 1000 * 60 * 60 * 24 * 14
  }
});
```

Si elle n'est pas fournie, Auth utilise sa valeur par defaut interne.

## Securite

- Les mots de passe sont hashes avec Argon2id.
- Les tokens de session ne sont jamais stockes en clair.
- Les secrets TOTP et OAuth2 sont chiffres par la cle fournie.
- Les flows multi-etapes passent par le security pipeline.
- Les passkeys exigent TOTP avant ajout.
- Les backup codes regeneres sont affichables une seule fois.

## Routes

Les routes Auth sont montees par `createAuthModule(...)` ou par le preset `createFoundryIdentityPreset(...)`.

Elles restent separees du kernel et peuvent etre composees avec OAuth2, Business, Storage ou d'autres modules via le runtime Foundry.
