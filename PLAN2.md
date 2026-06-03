# PLAN2 - Extractions Futures

## Objectif

Cadrer les extractions futures sans les implementer maintenant.

## Notifications

Creer plus tard `packages/foundry-notifications`.

Le futur package portera :

- types notification ;
- repository notification ;
- service notification ;
- events notification ;
- transports email/webhook/in-app sous forme d'adapters.

Core ne devra conserver que les contrats evenementiels necessaires au runtime.

## Foundry Admin

Creer plus tard `packages/foundry-admin`.

Admin devra generer des routes/UI a partir de descriptors declares par les modules :

- ressources administrables ;
- actions disponibles ;
- schemas de formulaire ;
- policies/ACL requises ;
- read models ;
- operations auditables.

Aucun module metier ne doit coder ses propres routes admin.

## Outbox Globale

Stabiliser plus tard un runtime outbox global :

- adapters par store ;
- worker partage ;
- retry/backoff ;
- dead-letter ;
- diagnostics globaux.

Les modules peuvent garder leur outbox interne tant que le contrat global n'est pas suffisamment stable.

