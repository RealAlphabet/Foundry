# Priorites Foundry Runtime Et Modules

Objectif : verrouiller la separation entre kernel, modules et packages transversaux maintenant que Core est redevenu un runtime pur.

## 1. Tests D'Architecture

Etat : fait.

Fait :

- interdire les imports Core vers Auth, OAuth2, Business, Storage et Identity ;
- interdire les primitives identity dans `src/**` ;
- interdire les imports metier depuis `foundry-data`, `foundry-policy`, `foundry-acl` et `foundry-observability` ;
- verifier que `better-sqlite3` et `zod` restent dans les emplacements Core autorises.

Critere de fin : une regression de frontiere casse `npm test`.

## 2. Manifestes Packages

Etat : fait.

Fait :

- deplacer `argon2`, `otplib` et le peer optionnel WebAuthn vers `foundry-auth` ;
- declarer `express` et `zod` dans les packages qui les utilisent directement ;
- garder le root centre sur le kernel et ses adapters actuels ;
- regenerer `package-lock.json`.

Critere de fin : chaque workspace declare ses dependances directes.

## 3. Docs Et Specs

Etat : fait.

Fait :

- remplacer l'ancienne facade Core par `createFoundryKernel(...)` ou `createFoundryIdentityPreset(...)` selon le contexte ;
- remplacer les anciens chemins et aliases OAuth par `/oauth2/*` et `client.oauth2` ;
- documenter Core comme kernel sans Auth/OAuth2 ;
- documenter Auth et OAuth2 comme packages canoniques.

Critere de fin : les docs ne decrivent plus l'ancienne facade identity dans Core.

## 4. Auth Extensible

Etat : v1 fait.

Fait :

- ajouter les interfaces `AuthMethodProvider`, `AuthFlowHandler`, `CredentialVerifier`, `SessionIssuer` et `AccountLinkingPolicy` ;
- faire passer register/login password par les providers Auth ;
- exposer `SessionIssuer` via `foundry-auth` ;
- preparer `oauth2.login.complete -> policy -> SessionIssuer` pour les connexions deja liees ;
- preciser que OAuth2 et Passkey sont des extensions de l'auth, pas des responsabilites Core ;

Critere de fin : les futures methodes Auth peuvent s'accrocher au modele sans modifier le kernel.
