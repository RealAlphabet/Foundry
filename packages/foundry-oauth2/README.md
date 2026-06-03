# foundry-oauth2

Extension OAuth2 pour `foundry-auth`.

Le module gere :

- plusieurs instances d'un meme provider via `providerKey` ;
- regroupement provider via `providerType` ;
- linking de plusieurs comptes externes ;
- login OAuth2 controle par `loginEnabled` et policies ;
- authorization flows avec state, PKCE et redirect allowlist.

OAuth2 ne cree pas de session directement. Il delegue l'emission de session au service Auth.

## Docs

- [Guide OAuth2](docs/README.md)
- [Spec module](docs/spec.md)
