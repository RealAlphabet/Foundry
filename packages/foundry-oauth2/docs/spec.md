# OAuth2 Module

## Objectif

`foundry-oauth2` est une extension de `foundry-auth`.

Il gere :

- les providers OAuth2 configurables ;
- les connexions externes liees a un subject ;
- le login OAuth2 quand une connexion est explicitement autorisee ;
- les policies de linking, login et provisioning.

Core ne connait aucun type/service OAuth2.

## Provider Instance Model

OAuth2 separe la famille du provider et l'instance configuree :

```ts
interface OAuthProviderStrategy {
  providerKey: string;
  providerType: string;
  login?: {
    enabledByDefault?: boolean;
  };
  getAuthorizationUrl(input): string;
  exchangeCodeForTokens(input): Promise<OAuthTokenSet>;
  refreshTokens(refreshToken): Promise<OAuthTokenSet>;
  getUserInfo(tokens): Promise<OAuthUserInfo>;
}
```

- `providerType`: famille, par exemple `discord`.
- `providerKey`: instance stable, par exemple `discord-login`.

Le registry est indexe par `providerKey` et refuse les doublons.

Les providers standards supportent PKCE S256 via :

- `code_challenge` dans l'URL d'autorisation ;
- `code_verifier` lors de l'echange du code.

## OAuth2Connection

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

Un subject peut lier plusieurs comptes externes si les `providerUserId` different. Un meme compte externe ne peut pas etre deplace silencieusement vers un autre subject.

Les routes Identity construisent encore `{ type: "user", id }` via `runtime.http.subjectResolver`. Le login OAuth2 refuse les subjects non `user` tant que Foundry Auth emet des sessions user-based.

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

Toutes les routes sensibles passent par `ActionPipeline` avant d'appeler le provider externe.

## Policies

Policies dediees :

- `OAuth2ConnectionDecisionStrategy` (`OAuth2ConnectionPolicy` reste compatible) : autorise ou refuse la liaison d'un compte externe.
- `OAuth2LoginDecisionStrategy` (`OAuth2LoginPolicy` reste compatible) : autorise ou refuse l'usage d'une connexion existante pour login.
- `OAuth2ProvisioningStrategy` (`OAuth2ProvisioningPolicy` reste compatible) : optionnelle, peut creer ou lier un utilisateur lors d'un login OAuth2 non encore connu.

Par defaut, le provisioning automatique est desactive et un compte OAuth2 inconnu est refuse.

`loginEnabled` est persiste sur la connexion. Le login OAuth2 exige :

1. action `oauth2.login.complete` autorisee ;
2. provider trouve par `providerKey` ;
3. code OAuth2 echange ;
4. connexion trouvee par `providerKey + providerUserId` ;
5. `loginEnabled === true` ;
6. `OAuth2LoginDecisionStrategy` autorisee ;
7. session emise par `foundry-auth`.

Les routes HTTP utilisent aussi un flow persiste :

1. redirect URI verifiee contre une allowlist ;
2. state aleatoire retourne au client ;
3. hash du state stocke cote serveur ;
4. code verifier PKCE chiffre ;
5. callback consomme le state une seule fois ;
6. providerKey, kind et redirectUri doivent correspondre.

## Routes

```txt
/oauth2/:providerKey/authorize
/oauth2/:providerKey/callback
/oauth2/:providerKey/login/authorize
/oauth2/:providerKey/login/callback
/oauth2/connections
/oauth2/connections/:id
```

## Exemple

```ts
foundry.register(
  createOAuth2Module({
    encryptionKey,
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
  })
);
```
