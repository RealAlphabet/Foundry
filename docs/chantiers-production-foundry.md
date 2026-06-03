# Chantiers Production Foundry

Ce document garde le cap des prochains chantiers structurants. L'objectif est de durcir Foundry sans ajouter des features superficielles.

## Priorite 1 - OAuth2 Production Hardening

Objectif : rendre OAuth2 utilisable en production.

A faire :

- state OAuth2 persiste cote serveur et consomme une seule fois ;
- PKCE genere cote serveur et verifie par le provider quand supporte ;
- allowlist stricte des redirect URI ;
- routes OAuth2 qui refusent les callbacks sans state valide ;
- lifecycle token : refresh, revoke local, disconnect propre ;
- tests sur state invalide, state reuse, redirect non autorise, login non active.

## Priorite 2 - Runtime Lifecycle

Objectif : que le kernel pilote proprement les ressources longues.

A faire :

- `runtime.start()` ;
- `runtime.stop()` ;
- `runtime.dispose()` ;
- declarations de workers par module ;
- shutdown propre des stores, workers et dispatchers ;
- tests d'ordre start/stop et idempotence.

## Priorite 3 - Events Et Outbox Globales

Objectif : donner aux modules un contrat commun pour les evenements fiables.

A faire :

- outbox repository global optionnel ;
- worker/dispatcher outbox declare dans le runtime ;
- retry simple ;
- diagnostics backlog ;
- health check outbox ;
- migration progressive des outbox metier vers le contrat commun.

## Priorite 4 - Data Layer Production

Objectif : eviter qu'un adapter donne de fausses garanties.

A faire :

- capabilities explicites par adapter ;
- contract tests plus stricts ;
- docs migrations up/down, rename/drop, transformRecords ;
- erreurs claires quand une garantie n'est pas disponible ;
- preparation PostgreSQL/MongoDB sans supposer SQL dans les primitives.

## Priorite 5 - Observability Concrete

Objectif : rendre les problemes visibles sans dependance externe obligatoire.

A faire :

- logger console structure optionnel ;
- metrics memory optionnel pour tests/dev ;
- health route detaillee ;
- diagnostics route protegee ou optionnelle ;
- instrumentation action pipeline, repositories, outbox, oauth2, auth flows.

## Priorite 6 - Policy / ACL Boundary

Objectif : eviter la confusion entre policies simples et autorisation ABAC.

A faire :

- documenter quand utiliser policy vs ACL ;
- exemples serveur pour routes metier ;
- loaders standards pour modules sensibles ;
- actions sensibles en `acl: "required"` quand necessaire.

## Priorite 7 - SDK Clients

Objectif : rendre les clients stables et previsibles.

A faire :

- erreurs typees ;
- pagination homogene ;
- helpers d'acces ;
- surface identity/business/storage alignee avec les actions serveur.
