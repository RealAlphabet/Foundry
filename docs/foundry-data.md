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

## Statut

Ce package est concu comme le socle de migration.

La prochaine etape logique est de migrer progressivement les entites Business les plus simples vers `foundry-data`, en commencant par currencies, prices, products ou plans avant de toucher au ledger.
