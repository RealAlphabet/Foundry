# Foundry Business

Foundry Business est un module independant au-dessus de Foundry Core.

Il fournit des primitives metier :

- valeur : currencies, wallets, balances, ledger ;
- possession : inventory definitions et instances ;
- droits : entitlements ;
- packaging : products, plans, subscriptions ;
- promotions : coupons et gift cards.

Il ne connait aucun provider de paiement.

## Installation locale

```json
{
  "dependencies": {
    "foundry-business": "file:../Foundation-Core/packages/foundry-business",
    "foundry-business-client": "file:../Foundation-Core/packages/foundry-business-client"
  }
}
```

## Integration

```ts
import { createFoundationCore } from "foundation-core";
import { createBusinessModule } from "foundry-business";

const foundry = createFoundationCore({
  databasePath: "foundation.sqlite",
  encryptionKey
});

await foundry.register(
  createBusinessModule({
    mountPath: "/business",
    sqlite: {
      path: "foundry-business.sqlite"
    }
  })
);
```

Foundry Core ne depend pas de Business.

Le module Business depend seulement des contrats publics de Core :

- auth ;
- events ;
- extension runtime.

## Ledger

Les balances ne doivent jamais etre modifiees directement.

Tout changement de valeur passe par :

```ts
await business.services.ledger.transact({
  reason: "grant",
  entries: [
    {
      walletId,
      currencyId,
      amount: "100"
    }
  ]
});
```

Les montants sont stockes en string pour eviter les erreurs de flottants.

## Grant engine

Products, plans, subscriptions, coupons et gift cards partagent le meme moteur :

```ts
GrantService.apply(subjectId, grants, context)
```

Un grant peut accorder :

- currency ;
- inventory item ;
- entitlement ;
- duration extension.

## API

Routes utilisateur :

```txt
GET  /business/currencies
GET  /business/wallets
POST /business/wallets
GET  /business/wallets/:id/balances
GET  /business/balances
GET  /business/inventory
GET  /business/entitlements
GET  /business/products
GET  /business/plans
GET  /business/subscriptions
POST /business/subscriptions
POST /business/coupons/:code/redeem
POST /business/gift-cards/:code/redeem
```

Les routes admin restent hors perimetre. Elles pourront vivre dans `foundry-admin`.

## Client

```ts
import { FoundryBusinessClient } from "foundry-business-client";

const business = new FoundryBusinessClient({
  baseUrl: "http://localhost:3000",
  token
});

await business.wallets.list();
await business.balances.list();
await business.inventory.list();
await business.entitlements.list();
await business.subscriptions.list();
```

## Paiements

Stripe, PayPal, Apple et Google Play seront des adaptateurs futurs.

Ils ne modifieront pas directement les balances ou droits.

Ils appelleront les services Business :

- grant product ;
- create subscription ;
- redeem coupon ;
- apply grant.
