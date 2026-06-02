# Module Contract

## Objectif

Definir ce qu'un module Foundry doit declarer pour s'integrer proprement.

Un module ne doit pas etre seulement un paquet de routes et de services.

Il doit declarer ses donnees, actions, policies, hooks et besoins runtime.

## Interface cible

```ts
interface FoundryModuleDefinition {
  name: string;
  version?: string;
  dependencies?: ModuleDependency[];
  data?: ModuleDataDefinition;
  actions?: ActionDefinition[];
  policies?: PolicyDefinition[];
  routes?: ModuleRoutesDefinition;
  observability?: ModuleObservabilityDefinition;
  register(runtime: FoundryRuntime): void | Promise<void>;
}
```

## Dependencies

Un module declare ce dont il a besoin :

```ts
dependencies: [
  { name: "foundry-data", required: true },
  { name: "foundry-auth", required: false }
]
```

Le kernel valide les dependances avant demarrage.

## Data

Un module declare ses entites :

```ts
data: {
  entities: [subscriptionEntity, purchaseEntity],
  migrations?: [...]
}
```

Le module ne cree pas directement des tables SQLite.

## Actions

Un module declare ses actions :

```ts
actions: [
  {
    name: "business.product.purchase",
    inputSchema,
    handler
  }
]
```

Les actions critiques doivent passer par `runtime.actions.run`.

## Routes

Les routes sont un adapter d'entree.

Elles ne doivent pas contenir la logique metier.

Une route appelle une action ou un service protege par action pipeline.

## Policies standards

Un module peut fournir des policies standards :

```ts
policies: [
  subjectHasEntitlementPolicy,
  productOptionMaxPurchasesPolicy
]
```

Le moteur de policy les enregistre.

Le module ne doit pas posseder son propre moteur de policies.

## Hooks

Un module peut declarer des hooks :

```ts
hooks: {
  beforeAction: [...],
  afterAction: [...]
}
```

Les hooks doivent etre controles par l'action pipeline.

## Client SDK

Un module peut fournir :

- un client HTTP ;
- des helpers DX ;
- des types publics ;
- des erreurs typees.

Le client SDK ne doit pas contenir de logique de securite critique.

## Migration depuis l'etat actuel

`foundry-business` a deja :

- module registration ;
- services ;
- repositories ;
- routes ;
- policies ;
- client SDK.

Il manque :

- declaration data ;
- action definitions ;
- route guards configurables ;
- separation du policy engine ;
- dependency declaration standard.
