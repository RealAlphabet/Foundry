# Foundry Storage ACL

## Pourquoi Des Resource Loaders ?

Une route Storage connait souvent seulement une cible minimale :

```ts
target: { type: "storage.object", id: "object-1" }
```

Mais une ACL ne peut pas prendre une bonne decision avec seulement un id.

Pour savoir si un user peut supprimer l'objet, elle a besoin d'une ressource enrichie :

```ts
{
  type: "storage.object",
  id: "object-1",
  owner: { type: "user", id: "user-2" },
  attributes: {
    bucketId: "bucket-1",
    key: "private/file.txt",
    contentType: "text/plain",
    deletedAt: undefined
  }
}
```

Le resource loader sert a faire cette transformation :

```txt
target minimal -> repository lookup -> AclResource enrichie
```

Cela evite que Core ou `foundry-acl` dependent des repositories Storage.

## Loaders Standards

Storage fournit :

```ts
createStorageAclResourceLoaders(repositories)
```

Types resolus :

- `storage.bucket` ;
- `storage.object` ;
- `storage.upload_session`.

`storage.bucket` peut etre resolu par id ou par key.

## Exemple

```ts
import { AclRuleRegistry, defineAclRule } from "foundry-acl";
import { createFoundationCore } from "foundation-core";
import {
  createStorageAclResourceLoaders,
  createStorageModule,
  SQLiteStoragePersistence
} from "foundry-storage";

const storageRepositories = new SQLiteStoragePersistence({
  path: "foundry-storage.sqlite"
});

const acl = new AclRuleRegistry([
  defineAclRule({
    name: "storage.object.owner-only-delete",
    evaluate(ctx) {
      if (ctx.action !== "storage.object.delete") return { allowed: true };

      if (ctx.resource.owner?.type === ctx.subject.type && ctx.resource.owner.id === ctx.subject.id) {
        return { allowed: true };
      }

      return {
        allowed: false,
        reason: "storage_object_delete_forbidden",
        publicMessage: "Only the owner can delete this object"
      };
    }
  })
]);

const foundry = createFoundationCore({
  databasePath: "foundry.sqlite",
  encryptionKey,
  actions: {
    acl: {
      engine: acl,
      resources: createStorageAclResourceLoaders(storageRepositories)
    }
  }
});

foundry.register(
  createStorageModule({
    repositories: storageRepositories,
    actions: {
      "storage.object.download": { acl: "required" },
      "storage.object.delete": { acl: "required" },
      "storage.object.complete_upload": { acl: "required" }
    }
  })
);
```

## Actions Sensibles

Recommande en production :

- `storage.object.download`: `acl: "required"` ;
- `storage.object.delete`: `acl: "required"` ;
- `storage.object.complete_upload`: `acl: "required"` ;
- `storage.object.create_upload`: `acl: "required"` si les buckets existent deja et doivent etre controles par ACL.

Pour `storage.bucket.create`, preferer une policy ou une route admin dediee, car la ressource n'existe pas encore.

## Separation Des Responsabilites

Storage garde les invariants :

- session d'upload completee par son owner ;
- object key valide ;
- path traversal bloque ;
- tailles en safe integer ;
- provider key controlee.

ACL gere les decisions produit :

- qui peut lire ;
- qui peut supprimer ;
- qui peut uploader dans quel bucket ;
- quels buckets une organisation peut utiliser ;
- quelles ressources un admin peut operer.
