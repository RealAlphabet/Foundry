# Foundry Storage Policies

Cet exemple montre comment proteger Storage avec les mecanismes disponibles aujourd'hui :

- `actions` dans `createStorageModule` pour les checks proches de Storage ;
- `foundry-policy` pour les regles declaratives ;
- `foundry-acl` pour les decisions ABAC riches.

Storage ne declare pas de policies standards placeholder. Les policies produit comme `storage.upload.max-size` sont definies par l'application avec `foundry-policy`, puis attachees aux actions Storage.

## Exemple

```ts
import { randomBytes } from "node:crypto";
import { createFoundryIdentityPreset } from "foundry-identity";
import { MemoryRateLimitStore, RateLimitCheck } from "foundry-security";
import { definePolicy, PolicyRegistry } from "foundry-policy";
import { createStorageModule, LocalStorageProvider, SQLiteStoragePersistence } from "foundry-storage";

const storageRepositories = new SQLiteStoragePersistence({
  path: "foundry-storage.sqlite"
});
const rateLimitStore = new MemoryRateLimitStore();
const policies = new PolicyRegistry([
  definePolicy<{ maxSizeBytes: number }>("storage.upload.max-size", {
    validateConfig(config) {
      if (!config || typeof config !== "object" || typeof (config as { maxSizeBytes?: unknown }).maxSizeBytes !== "number") {
        throw new Error("maxSizeBytes is required");
      }
      return config as { maxSizeBytes: number };
    },
    evaluate(ctx, config) {
      const size = ctx.metadata.size;
      if (typeof size === "number" && size > config.maxSizeBytes) {
        return {
          effect: "deny",
          reason: "storage_upload_too_large",
          publicMessage: "Upload exceeds the configured application limit"
        };
      }
      return { effect: "allow" };
    }
  }),
  definePolicy("storage.upload.reserved-bucket", {
    evaluate(ctx) {
      if (ctx.metadata.bucketKey === "system" && ctx.userId !== "admin-user-id") {
        return {
          effect: "deny",
          reason: "storage_bucket_reserved",
          publicMessage: "This bucket is reserved"
        };
      }
      return { effect: "allow" };
    }
  })
]);

const foundry = await createFoundryIdentityPreset({
  databasePath: "foundry.sqlite",
  encryptionKey: randomBytes(32),
  actions: {
    policies
  },
  security: {
    policies: {
      "storage.object.create_upload": [
        new RateLimitCheck({
          store: rateLimitStore,
          key: (ctx) => `storage-upload:${ctx.subjectKey ?? ctx.ipAddress ?? "anonymous"}`,
          capacity: 20,
          refillPeriodMs: 60_000
        })
      ]
    }
  }
});

await foundry.register(
  createStorageModule({
    provider: new LocalStorageProvider({
      rootPath: "./uploads",
      routeBasePath: "/storage/_local"
    }),
    repositories: storageRepositories,
    actions: {
      "storage.object.create_upload": {
        policies: {
          refs: [
            { name: "storage.upload.max-size", config: { maxSizeBytes: 10 * 1024 * 1024 } },
            { name: "storage.upload.reserved-bucket" }
          ]
        }
      }
    }
  })
);

await foundry.start();
```

## Separation Des Responsabilites

Storage doit garder les invariants non negociables :

- l'upload session appartient au subject qui la complete ;
- les provider keys ne permettent pas de path traversal ;
- les tailles sont des safe integers ;
- une session expiree ne peut pas creer d'objet.

Les regles produit doivent rester configurables :

- quota par user ou organisation ;
- bucket accessible a certains roles ;
- lecture publique ou privee avancee ;
- retention policy ;
- restrictions par MIME type ou taille selon le plan.

Pour ces regles, utiliser `foundry-policy`.

Les checks riches peuvent prendre la forme :

```ts
acl.can({
  subject: { type: "user", id: "user-1" },
  action: "storage.object.download",
  resource: { type: "storage.object", id: "object-1" },
  context: { request, metadata }
});
```

## Limite Actuelle

`ActionCheck` est volontairement simple. Il sait refuser, autoriser ou demander un challenge, mais il ne remplace pas un moteur ABAC complet.

Il est donc adapte pour les garde-fous modulaires, pas pour modeliser toute la politique d'autorisation d'une application complexe.
