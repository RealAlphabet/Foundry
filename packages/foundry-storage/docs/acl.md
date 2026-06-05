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
import { AclRuleRegistry } from "foundry-acl";
import { createFoundryKernel } from "foundation-core";
import {
  createStorageAclResourceLoaders,
  createStorageModule,
  LocalStorageProvider,
  createStandardStorageAclRules,
  SQLiteStoragePersistence
} from "foundry-storage";

const storageRepositories = new SQLiteStoragePersistence({
  path: "foundry-storage.sqlite"
});

const acl = new AclRuleRegistry(createStandardStorageAclRules());

const foundry = createFoundryKernel({
  actions: {
    acl: {
      engine: acl,
      resources: createStorageAclResourceLoaders(storageRepositories)
    }
  }
});

foundry.register(
  createStorageModule({
    provider: new LocalStorageProvider({
      rootPath: "./uploads",
      routeBasePath: "/storage/_local"
    }),
    repositories: storageRepositories,
    actions: {
      "storage.object.download": { acl: "required" },
      "storage.object.delete": { acl: "required" },
      "storage.object.complete_upload": { acl: "required" }
    }
  })
);
```

## Rules Standards

Storage fournit :

```ts
createStandardStorageAclRules()
```

Rules incluses :

- `storage.object.owner-only-delete` ;
- `storage.object.owner-or-public-read` ;
- `storage.upload-session.owner-only-complete`.

Ces rules ne sont pas activees automatiquement. Le dev choisit :

- quelles rules enregistrer dans son `AclRuleRegistry` ;
- quelles actions Storage proteger avec `acl: "required"`.

## Actions Sensibles

Recommande en production :

- `storage.object.download`: `acl: "required"` ;
- `storage.object.delete`: `acl: "required"` ;
- `storage.object.complete_upload`: `acl: "required"` ;
- `storage.object.create_upload`: `acl: "required"` si les buckets existent deja et doivent etre controles par ACL.

Pour `storage.bucket.create`, preferer une policy ou une action admin generee plus tard par `foundry-admin`, car la ressource n'existe pas encore.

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
- quelles ressources un futur module Admin pourra operer.
