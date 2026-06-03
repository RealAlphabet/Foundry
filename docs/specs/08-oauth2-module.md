# OAuth2 Module

## Objectif

Rendre OAuth2 extensible et separe de l'auth.

OAuth2 ne doit pas signifier seulement "login with Google".

Il gere des connexions externes liees a un subject.

## Etat implementation

`packages/foundry-oauth2` existe et expose :

- `createOAuth2Module(options)` ;
- `oauth2ActionNames` ;
- `createOAuth2ActionDefinitions` ;
- `OAuthProviderRegistry` ;
- les strategies compatibles Google/Discord historiques.

Core garde encore `OAuthService` et les exports historiques pendant la migration.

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

Ces actions sont declarees par `createOAuth2Module`.

Elles permettent de brancher des policies runtime sur :

- liaison de compte externe ;
- completion callback ;
- usage d'une connexion externe ;
- login OAuth2 futur.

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

Etat actuel : le module supporte surtout le link/unlink de connexions OAuth2 a un utilisateur authentifie.

Le login OAuth2 complet reste a specialiser plus tard avec une policy explicite :

```txt
oauth2.login.complete -> policy -> auth session
```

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

Par compatibilite, le module monte par defaut les routes historiques sur `/oauth`.

Le developpeur peut choisir :

```ts
foundry.register(
  createOAuth2Module({
    encryptionKey,
    mountPath: "/oauth2",
    providers: [myProvider],
    routes: { enabled: true }
  })
);
```

## Persistence

Avec le repository SQLite historique, `oauth_connections.user_id` reference `users.id`.

Donc en SQLite actuel, OAuth2 doit soit :

- partager le repository/stockage auth existant ;
- recevoir un `repositories.connections` compatible ;
- utiliser un adapter futur qui modelise cette contrainte differemment.

Exemple avec le repository Core existant pendant la transition :

```ts
foundry.register(
  createOAuth2Module({
    encryptionKey,
    providers: [myProvider],
    repositories: {
      connections: foundry.repositories.oauthConnections
    }
  })
);
```

## Migration depuis l'etat actuel

Aujourd'hui :

- OAuthService est dans Core ;
- Google/Discord sont configures dans `createFoundationCore` ;
- repository SQLite est specifique.

Fait :

- `createOAuth2Module` ;
- provider registry extensible ;
- actions OAuth2 declaratives.

Reste :

- data declarations OAuth2 ;
- policies link/login/usage ;
- integration Auth login optionnelle ;
- deplacement physique des sources hors Core.
