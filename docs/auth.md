# Auth

## User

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

## Session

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

Fonctionnalités :

* register
* login
* logout
* me
* list sessions
* revoke session

Sécurité :

* Argon2id pour les mots de passe
* tokens jamais stockés en clair
