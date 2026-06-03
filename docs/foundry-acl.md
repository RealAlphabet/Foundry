# Foundry ACL

## Objectif

`foundry-acl` est le futur moteur d'autorisation ABAC.

Il est volontairement separe de `foundry-policy`.

`foundry-policy` repond a :

```txt
Cette action est-elle acceptable maintenant ?
```

`foundry-acl` repond a :

```txt
Ce subject peut-il faire cette action sur cette ressource avec ces attributs ?
```

## Contrats

```ts
AclSubject
AclResource
AclContext
AclDecision
AclRule
AclEngine
```

## Exemple

```ts
import { AclRuleRegistry, defineAclRule } from "foundry-acl";

const acl = new AclRuleRegistry([
  defineAclRule({
    name: "storage.object.owner-can-delete",
    evaluate(ctx) {
      if (ctx.action !== "storage.object.delete") return { allowed: true };
      if (ctx.resource.owner?.id === ctx.subject.id && ctx.resource.owner.type === ctx.subject.type) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: "storage_object_delete_forbidden",
        publicMessage: "You cannot delete this object"
      };
    }
  })
]);
```

## Limite Actuelle

Le package contient seulement les contrats et un registry simple.

Il n'est pas encore branche comme etape officielle de l'ActionPipeline, car l'ACL a besoin d'une specification plus riche :

- chargement de ressource ;
- attributs subject/resource ;
- cache ;
- multi-tenant ;
- deny/allow precedence ;
- audit des decisions ;
- integration avec Admin.

## Regle D'Architecture

Storage, Business, Auth et OAuth2 ne doivent pas embarquer leur propre moteur ACL.

Ils peuvent fournir des rules standards plus tard, mais le moteur doit rester global.
