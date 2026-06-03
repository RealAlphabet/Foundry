# Foundry Data

`foundry-data` est la couche de persistence commune des modules Foundry.

Elle ne remplace pas toutes les bases de donnees par un ORM universel. Elle fournit un contrat stable pour :

- declarer les entites d'un module ;
- appliquer des migrations idempotentes ;
- obtenir des repositories generiques ;
- executer des transactions ;
- utiliser une pagination cursor stable ;
- tester les futurs adapters avec les memes contract tests.

## Pourquoi ce package existe

Sans couche data commune, chaque module finit par recoder :

- tables SQLite ;
- mappers ;
- transactions ;
- pagination ;
- migrations ;
- tests repository.

`foundry-data` centralise ces garanties. Business, Auth, OAuth2 et Storage pourront declarer leurs schemas et consommer le meme runtime data.

## Garanties d'adapter

Chaque adapter expose ses `capabilities`.

Un module ne doit pas supposer que le moteur est SQL. Il doit s'appuyer sur les primitives de `foundry-data`.

Un adapter production doit documenter et tester :

- transactions racines ;
- transactions imbriquees ou refus explicite ;
- indexes uniques ;
- JSON ;
- pagination cursor stable ;
- migrations ;
- lock de migration ;
- checksum mismatch ;
- dry-run non-mutant ;
- rename/drop/add field ;
- transformRecords ;
- raw migrations si l'adapter les expose.

Si une capacite n'est pas disponible, l'adapter doit l'annoncer clairement ou refuser l'operation avec une erreur explicite. Il ne doit jamais simuler une garantie qu'il ne peut pas tenir.

## Exemple

```ts
import { SQLiteDataStore, defineEntity, field } from "foundry-data";

const subscriptionEntity = defineEntity("business.subscription", {
  collection: "business_subscriptions",
  fields: {
    id: field.id(),
    subject: field.subjectRef().indexed(),
    planId: field.text().indexed(),
    status: field.enumOf(["active", "cancelled", "expired"] as const).indexed(),
    startsAt: field.datetime().indexed(),
    expiresAt: field.datetime().nullable(),
    cancelAtPeriodEnd: field.boolean().default(false)
  },
  indexes: [["subject"], ["status", "expiresAt"]]
});

const data = new SQLiteDataStore({ path: "app.sqlite" });

await data.migrate([subscriptionEntity]);

const subscriptions = data.repo(subscriptionEntity);

await data.transaction.run(async (tx) => {
  await tx.repo(subscriptionEntity).create({
    subject: { type: "user", id: "usr_123" },
    planId: "plan_premium_monthly",
    status: "active",
    startsAt: new Date().toISOString(),
    expiresAt: null
  });
});
```

## Types supportes

- `id`
- `text`
- `integer`
- `boolean`
- `datetime`
- `json`
- `enum`
- `amount`
- `subjectRef`
- `encryptedText`

Les montants sont stockes sous forme de string canonique en unite mineure :

```txt
"1050"  OK
"0"     OK
"10.5"  refuse
"01"    refuse
"1e3"   refuse
```

## Transactions

SQLite utilise :

```txt
BEGIN IMMEDIATE
COMMIT
ROLLBACK
```

Les transactions imbriquees utilisent des savepoints.

Les transactions racines sont serialisees sur la connexion SQLite afin d'eviter deux transactions concurrentes sur la meme connexion.

```ts
await data.transaction.run(async (tx) => {
  await tx.repo(walletEntity).update(walletId, { ... });

  await tx.transaction.run(async (nested) => {
    await nested.repo(outboxEntity).create({ ... });
  });
});
```

## Pagination

La pagination est cursor-based.

Le cursor est opaque et encode les valeurs du tri.

```ts
const page = await repo.paginate({
  where: { subject: { type: "user", id: "usr_123" } },
  orderBy: [{ field: "createdAt", direction: "desc" }],
  limit: 20
});

const nextPage = await repo.paginate({
  cursor: page.nextCursor ?? undefined,
  orderBy: [{ field: "createdAt", direction: "desc" }],
  limit: 20
});
```

Si le champ `id` n'est pas dans le tri, il est ajoute automatiquement comme tie-breaker stable.

## Migrations

`data.migrate([entity])` :

- cree la table si elle n'existe pas ;
- ajoute les colonnes manquantes ;
- cree les indexes ;
- refuse d'ajouter une colonne obligatoire sans default sur une table non vide ;
- enregistre un checksum dans `foundry_data_migrations`.

Les migrations destructives restent explicites. Le package ne supprime pas automatiquement une colonne ou une table.

## Migrations explicites up/down

Les auto-migrations declaratives couvrent uniquement les changements sans ambiguite.

Pour les changements destructifs ou ambigus, il faut ecrire une migration versionnee :

- rename field ;
- rename collection ;
- drop field ;
- add field ;
- transform records ;
- backfill ;
- split/merge de champs ;
- migration de donnees metier.

Exemple :

```ts
import { defineMigration, defineMigrations, irreversibleMigration } from "foundry-data";

export const migrations = defineMigrations([
  defineMigration({
    id: "2026_06_02_001_profile_v2",
    description: "Rename displayName to fullName and remove legacyCode",

    async up(ctx) {
      await ctx.renameField({ target: profileV1Entity, from: "displayName", to: "fullName" });
      await ctx.dropField({ target: profileV1Entity, field: "legacyCode" });
    },

    async down(ctx) {
      await ctx.renameField({ target: profileV2Entity, from: "fullName", to: "displayName" });
      await ctx.addField({ target: profileV1Entity, field: "legacyCode" });
    }
  }),

  defineMigration({
    id: "2026_06_02_002_remove_deleted_payload",

    async up(ctx) {
      await ctx.dropField({ target: profileEntity, field: "deletedPayload" });
    },

    async down() {
      irreversibleMigration("deleted_payload data was deleted");
    }
  })
]);
```

Execution :

```ts
await data.migrate({
  migrations,
  entities: [profileEntity]
});
```

Rollback explicite :

```ts
await data.migrate({
  migrations,
  direction: "down",
  steps: 1
});
```

Un `down` exige volontairement `steps` ou `target`. Cela evite de rollback toute une base par accident.

Dry-run :

```ts
const plan = await data.migrate({
  migrations,
  entities: [profileEntity],
  dryRun: true
});
```

Le dry-run retourne un plan mais n'execute aucune operation de persistence.

Il est teste comme une garantie de production : ni le schema ni le registre de migrations ne doivent changer.

## Primitives portables

Le contexte de migration expose des primitives logiques, pas des primitives SQL :

```ts
await ctx.renameCollection("old_profiles", "profiles");

await ctx.renameField({
  target: profileV1Entity,
  from: "displayName",
  to: "fullName",
  toTarget: profileV2Entity
});

await ctx.addField({
  target: profileV2Entity,
  field: "normalizedName"
});

await ctx.transformRecords(profileV2Entity, (profile) => {
  return {
    normalizedName: profile.fullName.toLowerCase()
  };
});

await ctx.dropField({
  target: profileV2Entity,
  field: "legacyCode"
});
```

Si SQLite peut faire un `ALTER TABLE`, l'adapter l'utilise.

Si MongoDB doit faire un update document par document, l'adapter le fait.

Si un moteur ne supporte pas nativement un rename/drop, c'est a l'adapter de l'emuler avec sa meilleure strategie : rebuild, copy-on-write, batch update, ou refus explicite si la garantie n'est pas disponible.

## Contexte d'execution

Chaque migration explicite recoit son propre `MigrationContext`.

Ce contexte est cree par l'adapter pour une seule etape :

```txt
open transaction/session/connection
create ctx for migration id
run migration.up(ctx) or migration.down(ctx)
record migration status
commit or rollback
```

Le contexte expose :

```ts
ctx.execution.migrationId
ctx.execution.direction
ctx.execution.adapterName
ctx.execution.capabilities
```

Exemple :

```ts
defineMigration({
  id: "2026_06_02_001_backfill_profiles",
  async up(ctx) {
    console.log(ctx.execution.migrationId);
    console.log(ctx.execution.adapterName);

    await ctx.transformRecords(profileEntity, mapper);
  },
  async down() {}
});
```

L'adapter n'a pas a deviner si plusieurs operations appartiennent a la meme migration : toutes les operations appelees via ce `ctx` appartiennent a cette etape.

Pour SQLite, ce contexte utilise la connexion active et la transaction active.

Pour PostgreSQL, ce serait un client transactionnel.

Pour MongoDB, ce serait une session.

Le raw adapter recoit le meme scope :

```ts
await ctx.raw<SQLiteRawMigrationAdapter, void>("sqlite", async (sqlite) => {
  console.log(sqlite.execution.migrationId);
});
```

## transformRecords

`transformRecords` sert aux migrations de donnees.

Ce n'est pas une migration de schema. C'est l'outil a utiliser quand les records existants doivent etre recalcules ou backfilles.

Cas typiques :

- remplir un nouveau champ ;
- normaliser une valeur ;
- split un champ en plusieurs champs ;
- merger plusieurs champs ;
- migrer un format JSON ;
- nettoyer une ancienne representation avant suppression.

Exemple `addField + transformRecords` :

```ts
await ctx.addField({
  target: profileV2Entity,
  field: "normalizedName"
});

await ctx.transformRecords(
  profileV2Entity,
  (profile) => {
    if (!profile.fullName) {
      return null;
    }

    return {
      normalizedName: profile.fullName.toLowerCase()
    };
  },
  { batchSize: 500 }
);
```

Fonctionnement :

1. l'adapter lit les records de l'entite dans le contexte d'execution actif ;
2. il appelle le mapper pour chaque record ;
3. si le mapper retourne un patch, le record est mis a jour ;
4. si le mapper retourne `null`, `undefined` ou un objet vide, le record est ignore.

L'implementation SQLite traite les records par pages stables ordonnees par `id`.

`batchSize` controle le nombre de records lus par page :

```ts
await ctx.transformRecords(entity, mapper, {
  batchSize: 1000
});
```

Regles recommandees :

- garder le mapper deterministe ;
- eviter les appels reseau dans le mapper ;
- ne pas modifier le champ utilise comme identifiant ;
- preferer plusieurs petites migrations a une migration enorme ;
- tester la migration sur un snapshot realiste avant production.

Pour les tres gros volumes, un adapter pourra fournir une strategie plus efficace : cursor natif, streaming, job progressif, ou refus si l'operation ne peut pas etre garantie dans une migration transactionnelle.

## Raw adapter

Les operations specifiques a un moteur restent possibles, mais elles doivent etre explicites :

```ts
import type { SQLiteRawMigrationAdapter } from "foundry-data";

await ctx.raw<SQLiteRawMigrationAdapter, void>("sqlite", async (sqlite) => {
  await sqlite.sql("CREATE INDEX profiles_full_name_idx ON profiles (full_name)");
});
```

Une migration qui utilise `raw("sqlite", ...)` n'est plus portable. C'est acceptable pour un cas bas niveau, mais ce n'est pas le chemin par defaut.

## Registre et lock

Les migrations sont stockees dans :

```txt
foundry_data_migrations
- id
- checksum
- kind
- status
- applied_at
- rolled_back_at
- batch
```

Les auto-migrations d'entites ont `kind = "entity"`.

Les migrations explicites ont `kind = "explicit"`.

Pendant une migration reelle, SQLite prend un lock applicatif dans :

```txt
foundry_data_migration_lock
```

La migration est executee dans une transaction quand l'adapter le supporte. En cas d'erreur, les changements de persistence et l'enregistrement de migration sont rollback.

Si le code d'une migration deja appliquee change, son checksum ne correspond plus et `foundry-data` bloque. Il faut creer une nouvelle migration au lieu de modifier une migration historique.

Si un autre runner detient deja le lock, la migration echoue explicitement. Un orchestrateur peut alors retry plus tard, mais l'adapter ne doit pas lancer deux migrations concurrentes sur la meme base.

## Contract tests

Chaque adapter doit passer la meme suite :

```ts
import { registerDataRepositoryContractTests, SQLiteDataStore } from "foundry-data";

registerDataRepositoryContractTests({
  name: "SQLiteDataStore",
  createStore() {
    return new SQLiteDataStore({ path: ":memory:" });
  }
});
```

La suite couvre :

- create/find/update/count ;
- defaults et nullable ;
- JSON ;
- `SubjectReference` ;
- contraintes uniques ;
- rollback transactionnel ;
- savepoints imbriques ;
- pagination cursor stable.
- migrations explicites up/down ;
- dry-run ;
- dry-run non-mutant ;
- lock de migration ;
- checksum mismatch ;
- rename/drop ;
- add field ;
- transform records.

## Statut

Ce package est le socle data transverse de Foundry.

SQLite est l'adapter production de reference actuel. Son implementation est organisee en composants internes :

- store/runtime ;
- repository entity ;
- transaction manager ;
- migration runner ;
- migration context et raw adapter.

Les futurs adapters PostgreSQL ou MongoDB doivent respecter les memes contrats et passer les contract tests avant d'etre consideres production-ready.
