# OAuth2

OAuth2 est une extension de Foundry Auth. Il gere les comptes externes lies a un subject et peut aussi servir de methode de login quand la connexion l'autorise explicitement.

## Provider Instances

Un provider OAuth2 separe deux notions :

```ts
interface OAuthProviderStrategy {
  providerKey: string;
  providerType: string;
  login?: {
    enabledByDefault?: boolean;
  };

  getAuthorizationUrl(...);
  exchangeCodeForTokens(...);
  refreshTokens(...);
  getUserInfo(...);
}
```

`providerType` represente la famille, par exemple `discord`.
`providerKey` represente une instance configuree stable, par exemple `discord-login` ou `discord-community`.

Cela permet d'enregistrer plusieurs instances Discord pour des finalites differentes.

```ts
createOAuth2Module({
  allowedRedirectUris: ["https://app.example.com/oauth2/callback"],
  providers: [
    createDiscordOAuth2Provider({
      providerKey: "discord-login",
      clientId,
      clientSecret,
      defaultScopes: ["identify", "email"],
      login: { enabledByDefault: true }
    }),
    createDiscordOAuth2Provider({
      providerKey: "discord-community",
      clientId,
      clientSecret,
      defaultScopes: ["identify", "guilds"],
      login: { enabledByDefault: false }
    })
  ]
});
```

Les routes HTTP pretes a l'emploi exigent une redirect URI autorisee. Si aucune allowlist globale ou provider n'est configuree, le demarrage d'un flow HTTP OAuth2 est refuse.

## Connections

```ts
interface OAuthConnection {
  id: string;
  subject: { type: string; id: string };
  providerKey: string;
  providerType: string;
  providerUserId: string;
  loginEnabled: boolean;
  scopes: string[];
  createdAt: string;
}
```

La contrainte logique est `providerKey + providerUserId`.

Un subject peut lier plusieurs comptes externes si `providerUserId` differe. Le meme compte externe ne peut pas etre reassigne silencieusement a un autre subject pour la meme `providerKey`.

Les routes Identity continuent a construire `{ type: "user", id }` via `runtime.http.subjectResolver`. Le login OAuth2 n'emet une session Auth que pour un subject `user`, tant que le modele de session Auth reste user-based.

`loginEnabled` est persiste. Une connexion OAuth2 peut donc etre autorisee pour lier un compte sans etre autorisee pour se connecter.

## Routes

```txt
GET  /oauth2/:providerKey/authorize
POST /oauth2/:providerKey/callback
GET  /oauth2/:providerKey/login/authorize
POST /oauth2/:providerKey/login/callback
GET  /oauth2/connections
DELETE /oauth2/connections/:id
```

Les callbacks passent par `ActionPipeline` avant l'echange OAuth2, ce qui permet de brancher rate limit, captcha, ACL ou policies.

Les routes utilisent un flow OAuth2 persiste :

- `state` aleatoire retourne au client ;
- hash du `state` stocke cote serveur ;
- `state` consommable une seule fois ;
- PKCE S256 genere cote serveur ;
- `code_verifier` chiffre en stockage temporaire ;
- callback refuse si `state`, `providerKey` ou `redirectUri` ne correspondent pas.

## Decision Strategies

OAuth2 expose des strategies de decision dediees. Les anciens noms `*Policy` restent compatibles, mais les aliases recommandes evitent la confusion avec `foundry-policy` :

```ts
OAuth2ConnectionDecisionStrategy
OAuth2LoginDecisionStrategy
OAuth2ProvisioningStrategy
```

`foundry-policy` reste le moteur declaratif attache aux actions `oauth2.*` via `ActionPipeline`.

Le login OAuth2 verifie toujours `loginEnabled === true` avant d'emettre une session Auth.

Les tokens doivent etre chiffres via AES-256-GCM.
