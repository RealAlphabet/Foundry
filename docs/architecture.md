# Architecture

Foundry est organise autour d'un kernel minimal et de modules independants.

```txt
foundation-core
  module registry
  action pipeline
  runtime lifecycle
  HTTP mounting

packages/
  foundry-auth
  foundry-oauth2
  foundry-identity
  foundry-data
  foundry-policy
  foundry-acl
  foundry-events
  foundry-observability
  foundry-business
  foundry-storage
  clients...
```

## Responsabilites

`foundation-core` ne connait pas les utilisateurs, sessions, OAuth2, wallets, subscriptions ou objects storage. Il expose les contrats permettant aux modules de s'enregistrer.

Les modules portent leur domaine :

- Auth gere les utilisateurs, credentials, sessions et challenges.
- OAuth2 etend Auth pour connecter ou authentifier via des comptes externes.
- Business gere la valeur, la possession et les droits.
- Storage gere buckets, objets, upload sessions et providers de stockage.
- Data, Policy, ACL, Events et Observability sont des briques transversales reutilisables.
- Security fournit rate limit, captcha, flows et challenges transverses, branchables dans `ActionPipeline` sans Auth.

## Flux Runtime

1. `createFoundryKernel(...)` cree le runtime.
2. `foundry.register(module)` valide le manifeste du module.
3. Le registry enregistre actions, policies, ACL, data declarations et observability declarations.
4. `module.register(runtime)` effectue le cablage imperatif restant : services, repositories, routes, workers.
5. `foundry.start()` demarre les workers declares.
6. `foundry.stop()` puis `foundry.dispose()` ferment proprement les ressources.

## Regles De Frontiere

- Core ne depend jamais de `foundry-auth`, `foundry-oauth2`, `foundry-business`, `foundry-storage` ou `foundry-identity`.
- Les packages transversaux ne dependent pas des modules metier.
- Les domaines ne manipulent pas directement SQLite.
- Les routes appellent des services via actions lorsque l'operation est sensible.
- Les decisions produit extensibles passent par policies, ACL, checks ou hooks, pas par du code hardcode dans Core.
- Les dossiers `core/` des packages ne dependent jamais d'Express ; les routes vivent dans `api/` et sont montees optionnellement par `module.ts`.
- Les packages HTTP separes (`foundry-*-express`) sont un chantier futur si les routes deviennent trop lourdes ou si un autre framework HTTP devient prioritaire.

## Format Canonique D'Un Module

Un module Foundry suit autant que possible la meme structure :

```txt
src/
  core/              primitives, services, ports, types domaine
  api/               routes HTTP optionnelles
  infrastructure/    repositories, providers et adapters
  policies/          policies standards implementees
  acl/               loaders et rules standards
  governance.ts      descriptors Admin/Privacy futurs
  entities.ts        declarations data si le module en possede
  actions.ts         noms/options d'actions
  module.ts          composition runtime
  index.ts           exports publics
```

`module.ts` est la couche d'assemblage. Il peut importer `api`, `core`, `infrastructure`, `governance` et declarer :

```ts
{
  name,
  version,
  dependencies,
  data,
  governance,
  actions,
  routes,
  observability,
  register(runtime)
}
```

Les options d'action module utilisent le contrat commun `ModuleActionOptions` :

```ts
{
  policies,
  acl,
  checks,
  challengeMode,
  hooks,
  security
}
```
