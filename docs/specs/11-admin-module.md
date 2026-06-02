# Admin Module

## Objectif

Foundry Admin fournit les routes et UI d'operation.

Il ne doit pas etre melange avec Business, Auth ou Storage.

## Responsabilites

- dashboards ;
- diagnostics ;
- health ;
- gestion users ;
- gestion sessions ;
- gestion OAuth2 connections ;
- gestion products/prices/plans ;
- gestion coupons/gift cards ;
- inspection ledger ;
- inspection purchases/quotes ;
- gestion storage buckets/objects ;
- workers et outbox ;
- corrections manuelles.

## Dependances

Admin peut dependre des modules qu'il administre.

Les autres modules ne dependent pas d'Admin.

## Actions Admin

Admin doit lui aussi utiliser action pipeline.

Exemples :

```txt
admin.business.product.create
admin.business.ledger.adjust
admin.auth.user.disable
admin.storage.bucket.create
```

Ces actions doivent etre protegees par policy/ACL.

## UI

UI cible :

- module-aware ;
- sections activees selon modules installes ;
- diagnostics par module ;
- forms generes partiellement depuis les schemas data si possible.

## Audit

Toutes les actions admin doivent produire :

- audit event ;
- actor ;
- target ;
- diff si applicable ;
- reason optionnelle.

## Migration depuis l'etat actuel

Aujourd'hui les routes admin riches sont absentes.

Cible :

- garder Business/Auth/Storage propres ;
- ajouter Admin apres stabilisation kernel/data/action/policy ;
- consommer les services/actions modules existants.
