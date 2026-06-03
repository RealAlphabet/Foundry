# Foundry Business Data Layer Checkup

## Etat actuel

Foundry Business garde ses repositories metier dans le package Business.

`foundry-data` ne possede pas les repositories Business. Il fournit seulement :

- definitions d'entites ;
- repositories generiques ;
- migrations ;
- transactions ;
- pagination ;
- contract tests.

Business definit et expose toujours ses contrats metier :

```txt
CurrencyRepository
PriceRepository
ProductRepository
PlanRepository
WalletRepository
LedgerRepository
...
```

## Migration realisee

Les entites simples du catalogue sont maintenant declarables avec `foundry-data` :

```txt
businessCurrencyEntity
businessWalletEntity
businessBalanceEntity
businessLedgerTransactionEntity
businessLedgerEntryEntity
businessProductEntity
businessPriceEntity
businessPlanEntity
businessInventoryDefinitionEntity
businessInventoryInstanceEntity
businessEntitlementEntity
businessQuoteEntity
businessPurchaseEntity
businessSubscriptionEntity
businessCouponEntity
businessCouponRedemptionEntity
businessGiftCardEntity
businessIdempotencyEntity
businessOutboxEntity
```

Les repositories metier correspondants ont une implementation data-backed :

```txt
DataCurrencyRepository
DataWalletRepository
DataLedgerRepository
DataProductRepository
DataPriceRepository
DataPlanRepository
DataInventoryRepository
DataEntitlementRepository
DataQuoteRepository
DataPurchaseRepository
DataSubscriptionRepository
DataCouponRepository
DataGiftCardRepository
DataIdempotencyRepository
DataBusinessOutboxRepository
DataBusinessReadModelRepository
```

Ils vivent dans :

```txt
packages/foundry-business/src/infrastructure/data
```

La classe SQLite Business utilise maintenant ces repositories pour :

- currencies ;
- wallets ;
- balances ;
- ledger ;
- products ;
- prices ;
- plans ;
- inventory ;
- entitlements ;
- quotes ;
- purchases ;
- subscriptions ;
- coupons ;
- gift cards ;
- idempotency ;
- outbox ;
- read models.

Les services Business ne changent pas d'API.

## Pourquoi ces entites d'abord

Ces entites ont ete migrees en premier car elles sont moins sensibles que le ledger :

- pas de balance comptable ;
- pas de double ecriture ledger ;
- pas d'idempotence critique ;
- pas de lifecycle complexe.

Cela permet de valider l'integration reelle avec `foundry-data` sans toucher immediatement aux zones les plus risquees.

`Quote` et `Purchase` ont ensuite ete migres car ils valident un cas plus realiste :

- pagination cursor par subject ;
- colonnes `subject_type` / `subject_id` indexables ;
- policies Business qui consultent les purchases ;
- statut de flow commercial sans ecriture comptable directe.

Cette migration a aussi ajoute un test de contrat `foundry-data` important : une pagination publique `limit: 500` doit pouvoir lire une ligne interne supplementaire pour detecter `nextCursor`, sans exposer une limite publique superieure.

`Subscription` est aussi data-backed maintenant. Cette migration couvre :

- creation de subscription ;
- pagination cursor par subject ;
- recherche des subscriptions actives ;
- expiration des subscriptions actives arrivees a echeance ;
- update partiel du lifecycle : renew, cancel now, cancel at period end, expire.

`Idempotency` et `Outbox` sont maintenant data-backed.

Pour `Idempotency`, le contrat metier reste base sur :

```txt
scope + key
```

Le repository ajoute seulement un `id` technique canonique pour `foundry-data`.

Cela evite d'exposer une cle primaire composee au data layer tant que cette primitive n'est pas encore standardisee, sans changer l'API metier :

```txt
find(scope, key)
create(scope, key)
complete(scope, key)
```

Pour `Outbox`, le repository data-backed couvre :

- append transactionnel ;
- list pending ;
- mark dispatched ;
- count pending.

`Wallet`, `Balance` et `Ledger` sont maintenant data-backed.

Le ledger conserve les garanties attendues :

- ecriture de transaction ledger ;
- ecriture des entrees ;
- recalcul de balance en unite mineure string ;
- prevention des balances negatives ;
- idempotency key au niveau transaction ledger ;
- rollback transactionnel via `BusinessTransactionManager`.

`Coupon` et `GiftCard` sont aussi data-backed :

- creation coupon ;
- redemption count ;
- redemption par subject ;
- gift card redeem ;
- reutilisation des policies/effects existants.

`ReadModels` est data-backed pour :

- balances par owner ;
- entitlements actifs ;
- subscriptions actives ;
- stats coupon ;
- diagnostics Business.

## Etat actuel SQLite Business

`sqlite-business.ts` ne contient plus les repositories SQLite legacy.

Il contient maintenant seulement :

- l'ouverture `better-sqlite3` ;
- le `SQLiteDataStore` ;
- le branchement des repositories data-backed ;
- le `SQLiteBusinessTransactionManager`.

Le schema SQLite Business est cree via :

```txt
SQLiteDataStore.migrateSync(businessDataEntities)
```

Pour le moment, Foundry Business part d'une base neuve.

Il n'y a pas de strategie de migration Business production dans ce cycle.

Si une ancienne table Business incompatible existe deja, l'initialisation doit echouer explicitement. Elle ne supprime pas les tables, ne reconstruit pas automatiquement le schema et ne tente pas de convertir les donnees.

Les migrations destructives/non destructives seront un chantier separe quand les contrats seront stabilises.

## Chantiers futurs non bloquants

1. Ajouter des contract tests Business reutilisables pour futurs adapters PostgreSQL/MongoDB.
2. Unifier proprement `BusinessTransactionManager` et `DataTransactionManager` pour eviter toute transaction imbriquee accidentelle.
3. Ajouter un adapter PostgreSQL prototype.
4. Ajouter une strategie de migration production non destructive avant toute vraie donnee client.

## Regle d'architecture

Un module Foundry doit posseder ses repositories metier.

Il peut les implementer avec `foundry-data`, mais il ne delegue pas son langage metier au data layer.

Correct :

```txt
Business service -> Business repository -> foundry-data repository -> adapter
```

Incorrect :

```txt
Business service -> foundry-data repository directement
```
