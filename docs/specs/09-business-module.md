# Business Module

## Objectif

Faire de Business un module consommateur des contrats plateforme.

Business ne doit pas posseder son propre moteur data, policy ou observability.

## Responsabilites

- currencies ;
- wallets ;
- balances ;
- ledger ;
- inventory minimal ;
- entitlements ;
- products ;
- acquisition options ;
- prices ;
- quotes ;
- purchases ;
- plans ;
- subscriptions ;
- coupons ;
- gift cards.

## Actions

Actions critiques :

```txt
business.wallet.create
business.ledger.transact
business.product.purchase
business.purchase.settle
business.quote.expire
business.subscription.create
business.subscription.renew
business.subscription.cancel
business.subscription.cancel_at_period_end
business.subscription.expire
business.coupon.redeem
business.gift_card.redeem
```

Ces actions doivent passer par action pipeline.

## Data

Business declare ses entites via `foundry-data`.

Priorite de migration :

1. currencies, prices, products ;
2. quotes, purchases, subscriptions ;
3. entitlements, inventory ;
4. wallets, ledger.

Le ledger exige des garanties transactionnelles fortes.

Si l'adapter data ne les fournit pas, Business doit refuser le demarrage ou l'action ledger.

## Policies

Business fournit des policies standards mais ne possede pas le moteur.

Exemples :

- `subject.has-entitlement` ;
- `subject.has-active-subscription-in-group` ;
- `product.option.max-purchases-per-subject` ;
- `coupon.max-redemptions-total`.

## Routes

Routes Business pretes a l'emploi restent optionnelles.

Elles doivent appeler les actions Business.

Le developpeur peut :

- utiliser les routes module ;
- les desactiver ;
- exposer ses propres routes ;
- garder les services Business pour les handlers.

## Admin

Business ne contient pas les routes admin riches.

Foundry Admin consomme Business pour :

- creer products ;
- gerer prices ;
- inspecter ledger ;
- gerer purchases ;
- corriger subscriptions.

## Migration depuis l'etat actuel

Business possede deja beaucoup de logique.

Refactor cible :

- extraire policies vers `foundry-policy` ;
- deplacer persistence vers `foundry-data` ;
- transformer les operations critiques en actions ;
- garder l'API service actuelle comme facade temporaire.
