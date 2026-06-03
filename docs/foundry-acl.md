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
AclResourceRef
AclResourceLoader
AclResourceLoaderRegistry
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

## Chargement De Ressource

L'ActionPipeline ne doit pas charger lui-meme les ressources metier.

Le resource loader sert a transformer une cible minimale d'action :

```ts
{ type: "storage.object", id: "object-1" }
```

en ressource autorisable :

```ts
{
  type: "storage.object",
  id: "object-1",
  owner: { type: "user", id: "user-2" },
  attributes: {
    bucketId: "bucket-1",
    contentType: "image/png"
  }
}
```

Sans loader, l'ACL ne voit qu'un type et un id. Elle ne peut pas savoir qui possede la ressource, a quel bucket elle appartient, si elle est supprimee, ou quels attributs doivent entrer dans la decision.

Un module fournit un loader :

```ts
import { AclResourceLoaderRegistry, defineAclResourceLoader } from "foundry-acl";

const resources = new AclResourceLoaderRegistry([
  defineAclResourceLoader({
    type: "storage.object",
    async load(ctx) {
      const object = await storage.repositories.objects.findById(ctx.ref.id!);
      if (!object) return null;

      return {
        type: "storage.object",
        id: object.id,
        owner: object.owner,
        attributes: {
          bucketId: object.bucketId,
          contentType: object.contentType,
          deletedAt: object.deletedAt
        }
      };
    }
  })
]);
```

Puis le runtime branche engine et loaders :

```ts
const foundry = createFoundationCore({
  databasePath: "foundry.sqlite",
  encryptionKey,
  actions: {
    acl: {
      engine: acl,
      resources
    }
  }
});
```

Une action active l'ACL explicitement :

```ts
foundry.actions.register({
  name: "storage.object.delete",
  acl: "required"
});
```

Si `acl: "required"` est configure sans engine, le pipeline echoue avec `action_acl_engine_required`.

Si aucune ressource n'est resolue, l'action est bloquee avec `acl_resource_not_found`.

## Limite Actuelle

Le package contient les contrats, un registry de rules et un registry de loaders.

L'ActionPipeline supporte l'ACL de maniere optionnelle et explicite, mais la specification ABAC avancee reste a faire :

- attributs subject/resource ;
- cache ;
- multi-tenant ;
- deny/allow precedence ;
- audit des decisions ;
- integration avec Admin.

## Regle D'Architecture

Storage, Business, Auth et OAuth2 ne doivent pas embarquer leur propre moteur ACL.

Ils peuvent fournir des rules standards plus tard, mais le moteur doit rester global.
