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

## Business policies

Products, plans, coupons et gift cards peuvent porter plusieurs policies.

La base stocke seulement les references et leurs configurations :

```ts
const coupon = await business.services.coupons.create({
  code: "WELCOME50",
  effects: [],
  policies: {
    mode: "all",
    refs: [
      {
        name: "coupon.max-redemptions-per-subject",
        config: { limit: 1 }
      },
      {
        name: "subject.has-no-active-subscription",
        config: { planGroup: "premium" }
      }
    ]
  }
});
```

Le code de la policy reste dans l'application ou dans un module Foundry :

```ts
import { defineBusinessPolicy } from "foundry-business";

business.services.policies.register(
  defineBusinessPolicy<{ limit: number }>("coupon.max-redemptions-per-subject", {
    validateConfig(config) {
      if (!config || typeof config !== "object" || typeof (config as { limit?: unknown }).limit !== "number") {
        throw new Error("limit is required");
      }
      return config as { limit: number };
    },
    async evaluate(ctx, config) {
      if (ctx.target.type !== "coupon") {
        return { allowed: true };
      }

      const count = await ctx.repositories.coupons.countRedemptions({
        couponId: ctx.target.value.id,
        subjectId: ctx.subjectId
      });

      return count >= config.limit
        ? { allowed: false, reason: "coupon.max_redemptions_per_subject_reached" }
        : { allowed: true };
    }
  })
);
```

Modes disponibles :

- `all` : toutes les policies requises doivent accepter ;
- `any` : au moins une policy requise doit accepter ;
- `advisory` sur une ref : la policy est evaluee mais ne bloque pas l'action.

Les actions actuellement protegees :

```txt
product.grant
plan.subscribe
coupon.redeem
gift_card.redeem
```

En cas de refus, Foundry Business emet `business.policy.denied` puis renvoie une `BusinessError` avec le `reason` de la policy.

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
