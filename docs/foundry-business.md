# Foundry Business

Foundry Business est un module independant au-dessus de Foundry Core.

Il fournit des primitives metier reutilisables :

- valeur : currencies, wallets, balances, ledger ;
- possession : inventory definitions et instances ;
- droits : entitlements ;
- packaging : products, plans, subscriptions ;
- promotions : coupons et gift cards.

Il ne connait aucun provider de paiement.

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

## Subjects

Les owners et subjects sont des references structurees :

```ts
const subject = { type: "user", id: userId };
```

Les routes utilisateur creent automatiquement ce subject depuis `req.user.id`.

Les repositories SQLite stockent ces references dans des colonnes indexables :

```txt
subject_type / subject_id
owner_type / owner_id
```

## Amounts

Les montants sont toujours stockes en unite mineure sous forme de string entiere canonique.

```ts
parseAmount("10.50", eur); // "1050"
formatAmount("1050", eur); // "10.50"
```

Regles :

- pas de flottants JavaScript ;
- calculs via `BigInt` ;
- pas de notation scientifique ;
- pas d'arrondi implicite ;
- `Currency.decimals` entre `0` et `30`.

## Ledger

Les balances ne doivent jamais etre modifiees directement.

```ts
await business.services.ledger.transact({
  reason: "grant",
  idempotencyKey: "provider:event:123",
  entries: [
    {
      walletId,
      currencyId,
      amount: "100"
    }
  ]
});
```

Par defaut, une transaction qui rendrait une balance negative est refusee.

## Wallet resolution

Foundry Business ne choisit jamais un wallet implicitement pour un grant currency.

Les montants sont definis dans les grants :

```ts
const product = await business.services.products.create({
  key: "starter-pack",
  displayName: "Starter Pack",
  grants: [
    { type: "currency", currencyId: creditsId, amount: "1000" },
    { type: "currency", currencyId: gemsId, amount: "50" }
  ]
});
```

La destination est fournie au moment d'appliquer le produit :

```ts
await business.services.products.grantProduct(subject, product.id, {
  walletsByCurrencyId: {
    [creditsId]: creditsWalletId,
    [gemsId]: gemsWalletId
  }
});
```

Si aucun wallet ne peut etre resolu, Foundry Business renvoie :

```txt
wallet_resolution_required
```

Le resolver strict fourni par defaut accepte :

- `grant.walletId` pour les appels bas niveau explicites ;
- `walletsByCurrencyId[currencyId]` dans le contexte d'application.

Il refuse :

- un wallet manquant ;
- un wallet inexistant ;
- un wallet qui n'appartient pas au subject.

Les policies ne choisissent pas le wallet.

Elles decident seulement si l'action est autorisee.

Un projet peut injecter son propre `WalletResolver` dans `createBusinessModule(...)`, mais le comportement recommande reste : pas de wallet par defaut cache.

## Transactions et idempotence

Les operations multi-repositories passent par le transaction manager Business.

```ts
await business.services.idempotency.run("webhook", eventId, async () => {
  return business.services.coupons.redeem(subject, "WELCOME", {
    walletsByCurrencyId: {
      [creditsCurrencyId]: creditsWalletId
    }
  });
});
```

SQLite utilise une transaction explicite `BEGIN IMMEDIATE / COMMIT / ROLLBACK`.

Exemple multi-repositories :

```ts
await business.repositories.transactions.run(async (tx) => {
  const currency =
    (await tx.currencies.findByCode("credits")) ??
    (await tx.currencies.create({
      code: "credits",
      displayName: "Credits",
      decimals: 0,
      transferable: true
    }));

  const wallet = await tx.wallets.findById(walletId);
  if (!wallet || wallet.owner.type !== subject.type || wallet.owner.id !== subject.id) {
    throw new Error("Wallet not found for subject");
  }

  await tx.ledger.transact({
    transaction: {
      reason: "starter_grant",
      idempotencyKey: `starter:${subject.type}:${subject.id}`
    },
    entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "100" }]
  });

  await tx.entitlements.grant({
    subject,
    key: "StarterAccess",
    revokedAt: undefined
  });

  await tx.outbox.append({
    type: "starter.granted",
    actor: subject,
    payload: { subject, walletId: wallet.id }
  });
});
```

## Grant engine

Products, plans, subscriptions, coupons et gift cards partagent le meme moteur :

```ts
GrantService.apply(subject, grants, context)
```

Le grant engine applique des avantages.

Il ne decide pas si une action est autorisee : ce role appartient aux policies.

## Coupon effects

Les coupons utilisent un `CouponEffectProcessorRegistry`.

Built-in v1 :

- `grant` applique des grants ;
- `duration` exige un contexte subscription explicite ;
- `discount` echoue clairement tant que le module checkout/pricing n'existe pas.

Aucun effect inconnu ou non supporte n'est ignore silencieusement.

## Business policies

Products, plans, coupons et gift cards peuvent porter plusieurs policies.

```ts
const plan = await business.services.subscriptions.createPlan({
  key: "premium-yearly",
  groupKey: "premium",
  displayName: "Premium Yearly",
  grants: [],
  policies: {
    refs: [{ name: "plan.only-one-active-per-group" }]
  }
});
```

Policies standards incluses :

- `coupon.max-redemptions-total` ;
- `coupon.max-redemptions-per-subject` ;
- `coupon.valid-period` ;
- `subject.has-entitlement` ;
- `subject.not-has-entitlement` ;
- `subject.has-active-subscription` ;
- `subject.has-active-subscription-in-group` ;
- `subject.not-has-active-subscription-in-group` ;
- `plan.only-one-active-per-group` ;
- `product.requires-entitlement`.

Une policy custom reste possible :

```ts
business.services.policies.register(
  defineBusinessPolicy<{ limit: number }>("coupon.max-redemptions-per-subject.custom", {
    validateConfig(config) {
      const limit = (config as { limit?: unknown }).limit;
      if (typeof limit !== "number") throw new Error("limit is required");
      return { limit };
    },
    async evaluate(ctx, config) {
      const count = await ctx.repositories.coupons.countRedemptions({
        couponId: ctx.target.value.id,
        subject: ctx.subject
      });

      return count >= config.limit
        ? { allowed: false, reason: "coupon_limit_reached" }
        : { allowed: true };
    }
  })
);
```

## Observability et outbox

Foundry Business utilise l'observabilite exposee par Foundry Core :

- logger ;
- metrics ;
- tracer ;
- health checks ;
- diagnostics.

Par defaut, tout est noop.

Les noops existent pour trois raisons :

- ne pas imposer OpenTelemetry, Prometheus, Sentry ou Datadog ;
- ne pas ajouter de cout runtime tant que le projet n'a pas choisi son monitoring ;
- permettre aux tests et aux petits projets de demarrer sans configuration.

Le developpeur remplace seulement ce dont il a besoin :

```ts
const foundry = createFoundationCore({
  databasePath: "foundation.sqlite",
  encryptionKey,
  observability: {
    logger: {
      debug: (event) => console.debug(event),
      info: (event) => console.info(event),
      warn: (event) => console.warn(event),
      error: (event) => console.error(event)
    },
    metrics: {
      increment: (name, value = 1, tags = {}) => console.info("count", name, value, tags),
      observe: (name, value, tags = {}) => console.info("observe", name, value, tags),
      gauge: (name, value, tags = {}) => console.info("gauge", name, value, tags)
    },
    tracer: {
      startSpan(name, attributes = {}) {
        const startedAt = performance.now();
        return {
          setAttribute() {},
          end(error) {
            console.info("span", name, {
              durationMs: performance.now() - startedAt,
              attributes,
              error
            });
          }
        };
      }
    }
  }
});
```

Le module enregistre :

- health check `foundry-business.outbox` ;
- diagnostics `foundry-business` ;
- events outbox transactionnels.

Le worker optionnel peut dispatcher les events outbox :

```ts
await business.services.outbox.dispatchPending();
```

Exemple complet :

```txt
examples/foundry-business-observability
```

Il montre :

- comment brancher logger, metrics et tracer ;
- comment consulter health et diagnostics ;
- comment executer une transaction multi-repositories ;
- comment observer les timings repositories.

## API utilisateur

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
await business.subscriptions.create("plan-id", {
  idempotencyKey: "subscribe:user:plan",
  walletsByCurrencyId: {
    [creditsCurrencyId]: creditsWalletId
  }
});
```
