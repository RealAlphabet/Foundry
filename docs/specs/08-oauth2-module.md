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
- les strategies Google/Discord.

Core ne garde aucun type/service OAuth2 bas niveau. Les sources canoniques vivent dans `foundry-oauth2`.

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
-> auth SessionIssuer
```

Auth reste responsable des sessions.

Etat actuel : le module supporte :

```txt
oauth2.connection.complete_link -> lien sur user authentifie
oauth2.login.complete -> policy -> session Auth si la connexion existe deja
```

Un login OAuth2 sans connexion deja liee est refuse. La creation automatique de compte reste hors perimetre tant que les policies de linking/account provisioning ne sont pas stabilisees.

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
/oauth2/:provider/login/authorize
/oauth2/:provider/login/callback
/oauth2/connections
/oauth2/connections/:id
```

Le module monte par defaut ces routes sur `/oauth2`.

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

Avec le repository SQLite actuel, `oauth_connections.user_id` reference `users.id`.

Donc en SQLite actuel, OAuth2 doit soit :

- partager le repository/stockage auth existant ;
- recevoir un `repositories.connections` compatible ;
- utiliser un adapter futur qui modelise cette contrainte differemment.

Exemple avec connexion SQLite partagee :

```ts
foundry.register(
  createOAuth2Module({
    encryptionKey,
    providers: [myProvider],
    connection
  })
);
```

## Migration depuis l'etat actuel

Fait :

- `createOAuth2Module` ;
- provider registry extensible ;
- actions OAuth2 declaratives ;
- routes OAuth2 via action pipeline ;
- data declarations OAuth2 ;
- montage par defaut sur `/oauth2`.

Reste :

- policies link/login/usage ;
- integration Auth login optionnelle ;
- migration complete des repositories vers `foundry-data`.
