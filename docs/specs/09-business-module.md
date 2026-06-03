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

Actions critiques implementees :

```txt
business.product.grant
business.product.purchase
business.subscription.create
business.subscription.renew
business.coupon.redeem
business.gift_card.redeem
business.ledger.transaction.create
```

Ces noms sont exportes depuis `foundry-business` :

```ts
import { businessActionNames } from "foundry-business";
```

Le module declare ces actions dans `FoundryModule.actions`, donc `FoundryModuleRegistry` les enregistre avant `module.register(runtime)`.

Les routes sensibles pretes a l'emploi passent par :

```ts
runtime.actions.run(
  businessActionNames.productPurchase,
  context,
  () => services.products.purchase(...),
  { transactionManager: businessTransactionManager }
);
```

La route reste un adapter HTTP.

L'action pipeline porte :

- security checks transversaux ;
- policies runtime ;
- ACL si l'action l'active ;
- hooks ;
- observability action ;
- transaction manager d'action.

Le service Business porte encore la logique metier et les transactions internes. Si une action ouvre deja une transaction, les repositories Business detectent la transaction active et evitent une double transaction non maitrisee.

Actions ciblees a ajouter ensuite :

```txt
business.wallet.create
business.purchase.settle
business.quote.expire
business.subscription.cancel
business.subscription.cancel_at_period_end
business.subscription.expire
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

Les routes de lecture peuvent appeler directement les services.

Les routes mutatrices critiques doivent appeler les actions Business.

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
- completer les operations critiques restantes en actions ;
- garder l'API service actuelle comme facade temporaire.
