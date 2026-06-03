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
  acl?: ModuleAclDefinition;
  routes?: ModuleRoutesDefinition;
  observability?: ModuleObservabilityDefinition;
  register(runtime: FoundryRuntime): void | Promise<void>;
}
```

## Etat implementation

Core fournit maintenant `FoundryModuleRegistry`.

`foundry.register(module)` ne se contente plus d'appeler `module.register(runtime)`.

Ordre d'enregistrement :

```txt
1. valider nom/version/doublons
2. valider dependencies
3. enregistrer actions
4. enregistrer policies si un registry est disponible
5. enregistrer ACL rules/loaders si un port ACL est disponible
6. enregistrer health checks et diagnostics declaratifs
7. appeler module.register(runtime)
```

`module.register(runtime)` reste necessaire pour le cablage imperatif :

- creation des services ;
- injection des repositories ;
- montage des routes ;
- integration provider.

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

`FoundryModuleRegistry` transmet maintenant ces declarations a `runtime.data` avant `module.register(runtime)`.

Si le module declare `data` mais qu'aucun runtime data n'est configure, l'enregistrement echoue avec `module_data_runtime_required`.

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

Les declarations sans `evaluate` sont traitees comme des descriptions publiques et ne sont pas enregistrees dans le moteur.

## ACL

Un module peut declarer :

```ts
acl: {
  rules: [...],
  loaders: [...]
}
```

Ces declarations ne sont enregistrees que si le runtime a ete configure avec un port ACL.

Si un module declare des rules/loaders ACL sans port ACL, le runtime echoue explicitement.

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
- migration complete vers le runtime declaratif ;
- suppression progressive des registrations imperatives restantes.
