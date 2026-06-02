# A Faire Foundry Business

Ce document liste les chantiers Business volontairement repousses.

Le coeur actuel doit rester concentre sur :

- valeur ;
- possession ;
- droits ;
- acquisition ;
- subscriptions ;
- policies ;
- transactions ;
- idempotence.

Les sujets ci-dessous sont utiles, mais ne doivent pas alourdir le coeur tant que les contrats principaux ne sont pas stabilises.

## Adapters de paiement reels

Objectif :

- fournir des packages separes pour Stripe, PayPal, Apple, Google Play ou d'autres providers.

Utilite :

- creer un checkout provider depuis une `Quote` ;
- verifier les webhooks provider ;
- transformer un event provider en appel Business :

```ts
business.services.purchases.settlePayment(quoteId, {
  idempotencyKey
});
```

Regle :

- un adapter provider ne doit jamais appliquer les grants directement ;
- il verifie le paiement, Business applique les droits.

Pourquoi plus tard :

- le contrat `PaymentProviderAdapter` existe deja ;
- il faut d'abord stabiliser settlement, subscriptions et repository contracts.

## Foundry Admin

Objectif :

- creer un package separe pour administrer Foundry Core et Foundry Business.

Utilite :

- gerer currencies ;
- gerer prices ;
- gerer products et acquisition options ;
- gerer plans et subscriptions ;
- gerer coupons et gift cards ;
- consulter ledger, quotes, purchases ;
- relancer workers et diagnostics.

Regle :

- Foundry Business fournit les services ;
- Foundry Admin fournit routes admin, UI et workflows operateur.

Pourquoi plus tard :

- Business ne doit pas devenir Business + Admin ;
- l'admin doit consommer les APIs stabilisees.

## Cache products/prices

Objectif :

- mettre en cache les donnees de catalogue peu changeantes.

Utilite :

- reduire les lectures repetitives ;
- accelerer les pages catalogue ;
- eviter de recalculer les policies publiques simples.

Garde-fous :

- ne pas cacher les mutations ledger ;
- ne pas cacher les balances critiques ;
- invalider explicitement products, prices et plans.

Pourquoi plus tard :

- le cache dependra du futur adapter Redis ou d'un cache applicatif choisi par le dev.

## Reconciliation provider

Objectif :

- verifier periodiquement que les paiements provider et les purchases Business restent coherents.

Utilite :

- detecter un webhook manque ;
- detecter une quote payee mais non settlee ;
- detecter un refund provider non traite ;
- produire des alertes admin.

Exemple :

```txt
Stripe session paid
mais
Business purchase payment_required
```

Pourquoi plus tard :

- necessite au moins un adapter provider reel ;
- depend des APIs provider.

## Projections et read models avances

Objectif :

- optimiser les vues frequentes avec des read models dedies.

Utilite :

- timeline ledger ;
- dashboard revenue ;
- purchases recentes ;
- entitlements par produit ;
- quotes bloquees ;
- subscriptions expirant bientot.

Pourquoi plus tard :

- il faut d'abord stabiliser les events et le lifecycle subscriptions.

## Workers packagés

Objectif :

- fournir des workers reutilisables pour les taches de fond Business.

Utilite :

- dispatcher outbox ;
- expirer quotes ;
- expirer subscriptions ;
- nettoyer diagnostics ;
- executer reconciliation provider.

Pourquoi plus tard :

- les services existent ou vont exister ;
- il faut ensuite choisir un modele d'execution : process long-running, cron, queue, serverless.

## Adapters PostgreSQL et MongoDB

Objectif :

- fournir des implementations de persistance non SQLite.

Utilite :

- PostgreSQL pour production relationnelle ;
- MongoDB si certains produits preferent un stockage document ;
- contrats repositories portables.

Pourquoi plus tard :

- repository contract tests d'abord ;
- migrations et transactions doivent etre verrouillees avant d'ajouter des moteurs.

## Observability providers

Objectif :

- fournir des packages separes pour OpenTelemetry, Prometheus, Sentry, Datadog ou autres.

Utilite :

- exporter traces ;
- exporter metrics ;
- logger structure ;
- brancher alerting.

Pourquoi plus tard :

- les contrats noop existent deja ;
- les providers doivent rester optionnels et hors du coeur.
