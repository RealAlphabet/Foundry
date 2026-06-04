# foundry-oauth2

Extension OAuth2 pour `foundry-auth`.

Le module gere :

- plusieurs instances d'un meme provider via `providerKey` ;
- regroupement provider via `providerType` ;
- linking de plusieurs comptes externes ;
- login OAuth2 controle par `loginEnabled` et decision strategies ;
- authorization flows avec state, PKCE et redirect allowlist.

OAuth2 ne cree pas de session directement. Il delegue l'emission de session au service Auth.

Les policies `foundry-policy` restent attachees aux actions via `ActionPipeline`. Les decisions specialisees OAuth2 sont des strategies metier locales au module, par exemple autoriser une connexion externe a servir de login.

## Docs

- [Guide OAuth2](docs/README.md)
- [Spec module](docs/spec.md)
