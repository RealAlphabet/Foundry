# Foundry Policy

## Objectif

`foundry-policy` est le moteur commun pour les policies simples et composables.

Il ne remplace pas `foundry-acl`.

Une policy repond a :

```txt
Cette action est-elle acceptable maintenant ?
```

Une ACL ABAC repondra plus tard a :

```txt
Ce subject peut-il faire cette action sur cette ressource avec ces attributs ?
```

## Concepts

```ts
PolicyRegistry
PolicyDefinition
PolicySet
PolicyRef
PolicyContext
PolicyDecision
```

Une policy peut retourner :

- `allow` ;
- `deny` ;
- `challenge`.

## Exemple

```ts
import { definePolicy, PolicyRegistry } from "foundry-policy";

const policies = new PolicyRegistry([
  definePolicy<{ blockedTargetId: string }>("target.not-blocked", {
    validateConfig(config) {
      if (!config || typeof config !== "object") {
        throw new Error("config is required");
      }
      const value = config as { blockedTargetId?: unknown };
      if (typeof value.blockedTargetId !== "string") {
        throw new Error("blockedTargetId is required");
      }
      return { blockedTargetId: value.blockedTargetId };
    },
    evaluate(ctx, config) {
      if (ctx.target?.id === config.blockedTargetId) {
        return {
          effect: "deny",
          reason: "target_blocked",
          publicMessage: "Target is blocked"
        };
      }
      return { effect: "allow" };
    }
  })
]);
```

## Action Pipeline

Le Core peut brancher un moteur de policies :

```ts
const foundry = createFoundationCore({
  databasePath: "foundry.sqlite",
  encryptionKey,
  actions: {
    policies
  }
});
```

Une action peut ensuite declarer un `PolicySet` :

```ts
foundry.actions.register({
  name: "storage.object.delete",
  policies: {
    refs: [
      {
        name: "target.not-blocked",
        config: { blockedTargetId: "object-1" }
      }
    ]
  }
});
```

Ordre actuel dans l'ActionPipeline :

```txt
security checks
then foundry-policy
then action checks
then transaction
then handler
```

## Modes

Un `PolicySet` supporte :

```ts
{ mode: "all", refs: [...] }
{ mode: "any", refs: [...] }
```

Chaque ref supporte :

```ts
{ mode: "required" }
{ mode: "advisory" }
```

Les refs `advisory` sont evaluees mais ne bloquent pas l'action.

## Separation Avec ActionCheck

`ActionCheck` reste une primitive basse du pipeline.

Utiliser `foundry-policy` pour :

- policies configurables ;
- policies partagees entre modules ;
- validation stricte de config ;
- composition `all` / `any` ;
- future migration Business/Storage.

Utiliser `ActionCheck` pour :

- garde-fous locaux tres proches d'une action ;
- compatibilite temporaire ;
- integrations tres specifiques.

## Prochaine Etape

Migrer progressivement :

- les policies Business vers `foundry-policy` ;
- les checks variables Storage vers `foundry-policy` ;
- garder les invariants de domaine dans les services.
