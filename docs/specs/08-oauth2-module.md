# OAuth2 Module

## Objectif

Rendre OAuth2 extensible et separe de l'auth.

OAuth2 ne doit pas signifier seulement "login with Google".

Il gere des connexions externes liees a un subject.

## Concepts

### OAuth2Provider

Provider enregistrable :

```ts
interface OAuth2Provider {
  name: string;
  getAuthorizationUrl(input): string;
  exchangeCode(input): Promise<TokenSet>;
  refresh(input): Promise<TokenSet>;
  getUserInfo(tokens): Promise<OAuth2UserInfo>;
}
```

### OAuth2Connection

Compte externe lie :

```ts
OAuth2Connection {
  id;
  subject;
  provider;
  providerAccountId;
  scopes;
  tokens;
  createdAt;
  disabledAt?;
}
```

Un subject peut avoir plusieurs connexions chez le meme provider si le providerAccountId differe.

## Actions

```txt
oauth2.connection.start_link
oauth2.connection.complete_link
oauth2.connection.disconnect
oauth2.connection.refresh
oauth2.login.start
oauth2.login.complete
oauth2.connection.use
```

## Policies

Policies recommandees :

- link policy : peut-on lier ce compte externe ?
- login policy : cette connexion peut-elle authentifier ?
- usage policy : cette connexion peut-elle etre utilisee pour telle action ?
- provider scope policy : scopes requis/interdits ;
- account uniqueness policy : providerAccountId unique globalement ou par tenant.

## Auth integration

OAuth2 ne cree pas directement une session.

Flow recommande :

```txt
oauth2.login.complete
-> policies OAuth2 login
-> auth.session.create
```

Auth reste responsable des sessions.

## Storage tokens

Les tokens OAuth2 sont secrets.

Ils doivent utiliser :

- encrypted field via data layer ;
- rotation possible ;
- refresh token lifecycle ;
- revoke/disconnect.

## Routes

Routes optionnelles :

```txt
/oauth2/:provider/authorize
/oauth2/:provider/callback
/oauth2/connections
/oauth2/connections/:id
```

## Migration depuis l'etat actuel

Aujourd'hui :

- OAuthService est dans Core ;
- Google/Discord sont configures dans `createFoundationCore` ;
- repository SQLite est specifique.

Cible :

- `createOAuth2Module` ;
- provider registry extensible ;
- data declarations OAuth2 ;
- policies link/login/usage ;
- integration Auth optionnelle.
