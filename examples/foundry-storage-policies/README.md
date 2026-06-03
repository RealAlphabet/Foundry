# Foundry Storage Policies

Cet exemple montre comment proteger Storage avec les mecanismes disponibles aujourd'hui :

- `security.policies` dans Core pour les checks globaux comme rate limit, captcha ou challenge ;
- `actions` dans `createStorageModule` pour les checks proches de Storage ;
- le futur `foundry-acl` devra porter les decisions ABAC riches.

## Exemple

```ts
import { randomBytes } from "node:crypto";
import { createFoundationCore, MemoryRateLimitStore, RateLimitCheck } from "foundation-core";
import { createStorageModule, SQLiteStoragePersistence } from "foundry-storage";

const storageRepositories = new SQLiteStoragePersistence({
  path: "foundry-storage.sqlite"
});
const rateLimitStore = new MemoryRateLimitStore();

const foundry = createFoundationCore({
  databasePath: "foundry.sqlite",
  encryptionKey: randomBytes(32),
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

foundry.register(
  createStorageModule({
    repositories: storageRepositories,
    actions: {
      "storage.object.create_upload": {
        checks: [
          {
            name: "storage.upload.max-size",
            evaluate(ctx) {
              const size = ctx.metadata.size;
              if (typeof size === "number" && size > 10 * 1024 * 1024) {
                return {
                  effect: "deny",
                  reason: "storage_upload_too_large",
                  message: "Upload exceeds the configured application limit"
                };
              }
              return { effect: "allow" };
            }
          },
          {
            name: "storage.upload.reserved-bucket",
            evaluate(ctx) {
              if (ctx.metadata.bucketKey === "system" && ctx.userId !== "admin-user-id") {
                return {
                  effect: "deny",
                  reason: "storage_bucket_reserved",
                  message: "This bucket is reserved"
                };
              }
              return { effect: "allow" };
            }
          }
        ]
      }
    }
  })
);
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

Pour ces regles, utiliser temporairement `ActionCheck`.

Quand `foundry-acl` existera, les checks riches devront prendre la forme :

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
