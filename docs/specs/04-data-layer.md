# Foundry Data Layer

## Objectif

Reduire la duplication de persistence entre modules.

Chaque module declare ses entites de facon declarative.

Le data layer gere :

- schema ;
- migrations ;
- transactions ;
- repositories ;
- pagination ;
- adapters ;
- contract tests.

## Non objectif

Foundry Data n'est pas un ORM universel.

C'est un persistence toolkit pour modules Foundry.

## Entity definition

Exemple :

```ts
const subscriptionEntity = defineEntity("business.subscription", {
  collection: "business_subscriptions",
  fields: {
    id: id(),
    subject: subjectRef().indexed(),
    planId: text().indexed(),
    status: enumOf(["active", "cancelled", "expired"]).indexed(),
    startsAt: datetime().indexed(),
    expiresAt: datetime().nullable().indexed(),
    cancelAtPeriodEnd: boolean().default(false),
    cancelledAt: datetime().nullable()
  },
  indexes: [
    ["subject.type", "subject.id", "startsAt"],
    ["status", "expiresAt"]
  ]
});
```

## Field types

Types MVP :

- id ;
- text ;
- integer ;
- boolean ;
- datetime ;
- json ;
- enum ;
- amount ;
- subjectRef ;
- encryptedText ;
- nullable ;
- default.

## Repositories

Le data layer fournit des operations communes :

```ts
repo.create(input)
repo.findById(id)
repo.update(id, patch)
repo.delete(id)
repo.list(query)
repo.paginate(query)
```

Les modules peuvent ajouter des methods custom si necessaire.

## Transactions

Interface :

```ts
data.transaction.run(async (tx) => {
  await tx.repo("business.wallet").update(...);
});
```

Adapters :

- SQLite : `BEGIN IMMEDIATE / COMMIT / ROLLBACK` ;
- PostgreSQL : transaction SQL native ;
- MongoDB : session transaction si disponible ;
- custom : doit declarer ses garanties.

## Capabilities

Chaque adapter declare :

```ts
capabilities: {
  transactions: "none" | "single-store" | "full";
  uniqueIndexes: boolean;
  json: boolean;
  cursorPagination: boolean;
  migrations: boolean;
  nestedTransactions: boolean;
  renameCollection: boolean;
  addField: boolean;
  renameField: boolean;
  dropField: boolean;
  transformRecords: boolean;
  rawMigrations: boolean;
}
```

Ces flags ne sont pas decoratifs. Un adapter qui ne peut pas garantir une operation doit soit :

- l'emuler proprement ;
- fournir une strategie plus forte ;
- refuser explicitement avec une erreur claire.

Il ne doit pas pretendre supporter une operation seulement parce que le type TypeScript existe.

## Runtime Global

`foundry-data` fournit maintenant `FoundryDataRuntime`.

Le kernel expose un port optionnel :

```ts
runtime.data.registerModuleData(moduleName, module.data)
```

`FoundryModuleRegistry` applique les declarations data avant `module.register(runtime)`.

Ordre :

```txt
1. valider module/dependencies
2. enregistrer actions
3. enregistrer policies
4. enregistrer ACL
5. appliquer module.data via runtime.data
6. enregistrer observability
7. appeler module.register(runtime)
```

`createFoundryKernel(...)` cree un `FoundryDataRuntime` si `data.store` est fourni, ou reutilise `data.runtime`.

Le developpeur peut fournir son propre store :

```ts
import { FoundryDataRuntime, SQLiteDataStore } from "foundry-data";

const foundry = createFoundryKernel({
  data: {
    runtime: new FoundryDataRuntime({
      store: new SQLiteDataStore({ path: "data.sqlite" })
    })
  }
});
```

Un module qui declare `data` sans runtime data disponible est refuse explicitement.

Une action critique peut exiger :

```ts
requires: {
  transactions: "full"
}
```

Etat implementation : `ActionPipeline` peut exiger `transaction: "required"` et `createFoundryKernel(...)` branche un transaction manager global quand un `DataStore` est fourni.

## Migrations

Le data layer genere ou applique les migrations.

MVP :

- create table/collection ;
- add column/field ;
- create index ;
- add nullable field ;
- add default field.

Les migrations destructives doivent etre explicites.

Migrations explicites :

```ts
defineMigration({
  id: "2026_06_02_001_rename_field",
  up: async (ctx) => {
    await ctx.renameField({
      target: walletV1Entity,
      from: "owner",
      to: "subject",
      toTarget: walletV2Entity
    });
  },
  down: async (ctx) => {
    await ctx.renameField({
      target: walletV2Entity,
      from: "subject",
      to: "owner",
      toTarget: walletV1Entity
    });
  }
});
```

Regles :

- ne jamais deviner un rename automatiquement ;
- les primitives de migration parlent en collections/champs/records, pas en SQL ;
- l'adapter decide comment appliquer l'operation selon ses capacites ;
- chaque migration explicite recoit un `MigrationContext` scoped a son `migrationId`, sa direction et la session/transaction active de l'adapter ;
- `down` exige `steps` ou `target` ;
- les migrations destructives peuvent etre marquees irreversibles ;
- dry-run retourne un plan sans executer ;
- les migrations reelles prennent un lock ;
- le checksum d'une migration appliquee ne doit plus changer ;
- les operations raw adapter-specific sont possibles mais non portables.

## Pagination

Pagination standard :

```ts
paginate({
  where,
  orderBy: [{ field: "createdAt", direction: "desc" }, { field: "id", direction: "desc" }],
  limit,
  cursor
})
```

Le cursor est opaque.

## Contract tests

Chaque adapter doit passer une suite commune :

- create/find/update ;
- unique constraints ;
- transactions rollback ;
- cursor pagination stable ;
- JSON fields ;
- nullable/default values ;
- concurrent idempotency if supported.

## Migration depuis l'etat actuel

Aujourd'hui :

- Core et Business declarent manuellement tables SQLite, mappers et repositories.

Cible progressive :

1. definir `foundry-data` ;
2. migrer les entites Business les plus simples ;
3. migrer ledger avec garanties transactionnelles ;
4. migrer Auth ;
5. preparer Storage sur data layer des le depart.

Etat actuel :

- `foundry-data` existe ;
- Business et Storage declarent deja des entites ;
- `FoundryDataRuntime` applique les declarations module ;
- Business et Storage gardent encore leurs repositories metier propres.
