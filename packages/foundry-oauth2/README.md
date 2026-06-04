# foundry-oauth2

Extension OAuth2 pour Foundry.

Le module gere :

- plusieurs instances d'un meme provider via `providerKey` ;
- regroupement provider via `providerType` ;
- linking de plusieurs comptes externes ;
- login OAuth2 controle par `loginEnabled` et decision strategies ;
- authorization flows avec state, PKCE et redirect allowlist.

OAuth2 ne cree pas de session directement. Il delegue l'emission de session a un `sessionIssuer` compatible expose dans le runtime.

Le preset Identity compose `foundry-auth` + `foundry-oauth2`, mais `foundry-oauth2` ne depend plus de `foundry-auth`.

La crypto des tokens OAuth2 vient de `foundry-crypto`, pas d'Auth ni de Core.

Les policies `foundry-policy` restent attachees aux actions via `ActionPipeline`. Les decisions specialisees OAuth2 sont des strategies metier locales au module, par exemple autoriser une connexion externe a servir de login.

## Docs

- [Guide OAuth2](docs/README.md)
- [Spec module](docs/spec.md)
