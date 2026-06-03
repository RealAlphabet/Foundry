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

Le checkup de migration vers `foundry-data` est documente dans `docs/foundry-business-data-layer.md`.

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

## Product acquisition

Un `Product` represente ce que l'utilisateur obtient.

Une `AcquisitionOption` represente une maniere de l'obtenir.

Cela permet de modeliser :

- `500 credits` et `2 tickets` ;
- ou `100 gems` ;
- ou un paiement externe via une reference de prix.

Exemple avec deux options internes :

```ts
const product = await business.services.products.create({
  key: "premium-pack",
  displayName: "Premium Pack",
  grants: [{ type: "entitlement", key: "Premium", durationDays: 30 }],
  acquisitionOptions: [
    {
      key: "credits-and-tickets",
      requirements: [
        { type: "wallet.currency", currencyId: creditsId, amount: "500" },
        { type: "wallet.currency", currencyId: ticketsId, amount: "2" }
      ]
    },
    {
      key: "gems",
      requirements: [{ type: "wallet.currency", currencyId: gemsId, amount: "100" }]
    }
  ]
});
```

L'utilisateur choisit l'option au moment de l'achat :

```ts
await business.services.products.purchase(subject, product.id, {
  optionKey: "credits-and-tickets",
  spendWalletsByCurrencyId: {
    [creditsId]: creditsWalletId,
    [ticketsId]: ticketsWalletId
  }
});
```

Pour une option interne, Foundry Business :

- verifie les policies du produit et de l'option ;
- debite les wallets explicitement fournis ;
- applique les grants du produit ;
- ecrit les events outbox ;
- fait tout cela dans une seule transaction Business.

Si le produit accorde aussi une currency, utilisez `grantWalletsByCurrencyId` :

```ts
await business.services.products.purchase(subject, product.id, {
  optionKey: "credits",
  spendWalletsByCurrencyId: {
    [creditsId]: spendingWalletId
  },
  grantWalletsByCurrencyId: {
    [bonusCurrencyId]: bonusWalletId
  }
});
```

L'alias `walletsByCurrencyId` existe pour les cas simples ou le projet veut utiliser la meme table de resolution pour les depenses et les grants.

Il reste explicite : Foundry Business ne choisit toujours pas de wallet cache.

## Prix externes et quotes

Foundry Business ne connait pas Stripe, PayPal ou un autre provider.

Pour preparer ces integrations, une option peut pointer vers une reference de prix :

```ts
await business.services.prices.create({
  key: "premium.monthly.usd",
  currencyCode: "USD",
  amount: "999",
  decimals: 2,
  active: true
});

const product = await business.services.products.create({
  key: "premium-monthly",
  displayName: "Premium Monthly",
  grants: [{ type: "entitlement", key: "Premium", durationDays: 30 }],
  acquisitionOptions: [
    {
      key: "card-usd",
      requirements: [{ type: "payment.price", priceRef: "premium.monthly.usd" }]
    }
  ]
});
```

Puis :

```ts
const result = await business.services.products.purchase(subject, product.id, {
  optionKey: "card-usd"
});

if (result.status === "payment_required") {
  // result.quote contient un snapshot fige : amount, currencyCode, decimals.
}
```

Quand une option contient `payment.price`, Foundry Business ne debite pas les wallets et n'applique pas encore les grants.

Il cree :

- une `Quote` avec un snapshot des montants ;
- un `Purchase` en statut `payment_required`.

Un adapter de paiement futur utilisera cette quote pour creer le checkout provider.

Quand le paiement est confirme par webhook, l'adapter appelle le settlement serveur :

```ts
const verified = await stripeAdapter.verifyWebhook(rawWebhookPayload);

if (verified.paid) {
  await business.services.purchases.settlePayment(verified.quoteId, {
    idempotencyKey: verified.idempotencyKey,
    grantWalletsByCurrencyId: {
      [bonusCurrencyId]: bonusWalletId
    }
  });
}
```

Le settlement :

- exige une `idempotencyKey` ;
- refuse une quote expiree ;
- passe la quote en `completed` ;
- passe le purchase en `completed` ;
- applique les grants du produit ;
- emet `quote.completed`, `purchase.completed` et `product.purchased`.

Le provider ne doit jamais appliquer les grants directement.

Si une quote ouverte expire, un worker peut la nettoyer :

```ts
await business.services.purchases.expireOpenQuotes({ limit: 100 });
```

Cela passe la quote en `expired`, annule le purchase associe si necessaire, puis emet :

```txt
quote.expired
purchase.failed
```

Un projet peut injecter son propre `PriceResolver` dans `createBusinessModule(...)` :

```ts
createBusinessModule({
  priceResolver: {
    async resolve(input) {
      const price = await myPriceBook.resolve(input.priceRef, {
        subject: input.subject,
        product: input.product
      });

      return {
        priceRef: input.priceRef,
        currencyCode: price.currencyCode,
        amount: price.amount,
        decimals: price.decimals
      };
    }
  }
});
```

Cela permet de garder les produits stables.

Si le prix `premium.monthly.usd` change demain, les produits n'ont pas besoin d'etre reecrits. Les nouvelles quotes utiliseront la nouvelle valeur resolue, les anciennes gardent leur snapshot.

## Payment provider adapters

Foundry Business expose seulement un contrat d'adapter.

Il ne fournit pas encore Stripe ou PayPal dans le coeur :

```ts
const stripeAdapter: PaymentProviderAdapter<Buffer> = {
  name: "stripe",
  async createCheckout(quote) {
    const session = await stripe.checkout.sessions.create({
      client_reference_id: quote.id,
      metadata: { quoteId: quote.id }
    });

    return {
      provider: "stripe",
      providerReference: session.id,
      redirectUrl: session.url ?? undefined
    };
  },
  async verifyWebhook(payload) {
    const event = verifyStripeSignature(payload);

    return {
      provider: "stripe",
      providerReference: event.id,
      quoteId: event.data.object.metadata.quoteId,
      paid: event.type === "checkout.session.completed",
      idempotencyKey: `stripe:${event.id}`
    };
  }
};
```

L'adapter verifie le provider.

Business finalise le droit possede.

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

## Subscriptions lifecycle

Une subscription active un plan.

Le lifecycle MVP production couvre maintenant :

- creation ;
- renewal ;
- annulation immediate ;
- annulation en fin de periode ;
- expiration par worker.

Créer une subscription :

```ts
const subscription = await business.services.subscriptions.create(subject, plan.id, {
  idempotencyKey: "subscribe:user:plan"
});
```

Renouveler :

```ts
await business.services.subscriptions.renew(subject, subscription.id, {
  idempotencyKey: "provider:event:renewal-1"
});
```

Le renouvellement :

- exige une subscription active ;
- etend `expiresAt` depuis la fin de periode actuelle si elle est future ;
- repart de maintenant si la periode est deja depassee ;
- remet `cancelAtPeriodEnd` a `false` ;
- applique les grants du plan ;
- emet `subscription.renewed`.

Annuler en fin de periode :

```ts
await business.services.subscriptions.cancelAtPeriodEnd(subject, subscription.id);
```

La subscription reste `active` jusqu'a `expiresAt`.

Annuler immediatement :

```ts
await business.services.subscriptions.cancelNow(subject, subscription.id);
```

Expirer les subscriptions dues :

```ts
await business.services.subscriptions.expireDue({ limit: 100 });
```

Cela passe les subscriptions actives expirees en `expired` et emet `subscription.expired`.

Les routes utilisateur verifient que la subscription appartient au subject courant derive de `req.user.id`.

## Pagination cursor-based

Les listes potentiellement volumineuses utilisent une pagination cursor-based :

- purchases ;
- quotes ;
- subscriptions.

Exemple service :

```ts
const firstPage = await business.services.purchases.list(subject, {
  limit: 20
});

const nextPage = firstPage.nextCursor
  ? await business.services.purchases.list(subject, {
      limit: 20,
      cursor: firstPage.nextCursor
    })
  : undefined;
```

Le resultat est :

```ts
{
  items: [...],
  nextCursor: "..."
}
```

Le cursor est opaque.

Le client ne doit pas le parser.

## Repository contract tests

Les contrats repository sont testes independamment de SQLite.

Le fichier reutilisable est :

```txt
tests/contracts/business-repository-contracts.ts
```

SQLite applique ce contrat via :

```txt
tests/foundry-business-sqlite-contract.test.ts
```

Ces tests servent de base pour PostgreSQL ou MongoDB.

Ils verifient notamment :

- rollback transactionnel multi-repositories ;
- ledger idempotent ;
- prevention des balances negatives ;
- pagination cursor subject-scoped ;
- persistance du lifecycle subscription.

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
- `product.requires-entitlement` ;
- `product.option.requires-entitlement` ;
- `product.option.available-period` ;
- `product.option.max-purchases-per-subject` ;
- `product.option.currency-allowed`.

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

## Proteger une route metier

Le client peut lire l'etat Business pour adapter l'UI.

Mais une action sensible doit etre protegee cote serveur.

Foundry Business fournit `requireBusinessPolicy(...)` pour evaluer une policy sur une route applicative.

Exemple avec une policy standard :

```ts
import { requireAuth } from "foundation-core";
import { requireBusinessPolicy } from "foundry-business";

const auth = requireAuth(foundry.services.auth);

app.get(
  "/api/reports",
  auth,
  requireBusinessPolicy({
    services: businessModule.services,
    repositories: businessModule.repositories,
    policies: {
      refs: [
        {
          name: "subject.has-entitlement",
          config: { key: "ReportsAccess" }
        }
      ]
    },
    target: {
      id: "GET /api/reports",
      key: "reports.read"
    }
  }),
  async (req, res) => {
    res.json({ reports: [] });
  }
);
```

Le middleware :

- utilise `req.user.id` comme subject `{ type: "user", id }` ;
- evalue les policies avec `action: "route.access"` ;
- emet `business.policy.denied` dans l'outbox en cas de refus ;
- renvoie une erreur `403`.

Une policy custom peut utiliser la meme registry :

```ts
businessModule.services.policies.register(
  defineBusinessPolicy<{ minimumCredits: string }>("reports.requires-minimum-credits", {
    validateConfig(config) {
      const minimumCredits = (config as { minimumCredits?: unknown } | null)?.minimumCredits;
      if (typeof minimumCredits !== "string") throw new Error("minimumCredits is required");
      return { minimumCredits };
    },
    async evaluate(ctx, config) {
      const balances = await ctx.repositories.readModels.balancesByOwner(ctx.subject);
      const credits = balances.find((balance) => balance.currencyId === "credits");

      return BigInt(credits?.amount ?? "0") >= BigInt(config.minimumCredits)
        ? { allowed: true }
        : { allowed: false, reason: "reports_minimum_credits_required" };
    }
  })
);
```

Puis :

```ts
app.post(
  "/api/reports/export",
  auth,
  requireBusinessPolicy({
    services: businessModule.services,
    repositories: businessModule.repositories,
    action: "reports.export",
    policies: {
      refs: [
        { name: "subject.has-entitlement", config: { key: "ReportsAccess" } },
        { name: "reports.requires-minimum-credits", config: { minimumCredits: "100" } }
      ]
    },
    target: {
      id: "POST /api/reports/export",
      key: "reports.export"
    }
  }),
  async (_req, res) => {
    res.json({ exportId: "..." });
  }
);
```

Recommandation :

- cote client : helpers `access.*` pour l'UX ;
- cote serveur : `requireBusinessPolicy(...)` pour la securite ;
- les handlers metier ne doivent pas faire confiance a un boolean envoye par le client.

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

Les diagnostics Business incluent notamment :

- outbox pending ;
- quotes ouvertes ;
- quotes ouvertes deja expirees ;
- purchases en attente de paiement ;
- denials de policies par action.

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

## Examples

```txt
examples/foundry-business-observability
```

Montre :

- observability custom ;
- health checks ;
- diagnostics ;
- transaction multi-repositories.

```txt
examples/foundry-business-pricing-adapters
```

Montre :

- options d'acquisition wallet-only ;
- choix entre plusieurs currencies ;
- prix externe via `payment.price` ;
- quote immutable ;
- fake payment adapter ;
- webhook simule ;
- settlement idempotent.

## API utilisateur

```txt
GET  /business/currencies
GET  /business/prices
GET  /business/wallets
POST /business/wallets
GET  /business/wallets/:id/balances
GET  /business/balances
GET  /business/inventory
GET  /business/entitlements
GET  /business/products
POST /business/products/:id/purchase
GET  /business/purchases
GET  /business/quotes
GET  /business/plans
GET  /business/subscriptions
POST /business/subscriptions
POST /business/subscriptions/:id/renew
POST /business/subscriptions/:id/cancel-at-period-end
POST /business/subscriptions/:id/cancel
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
await business.products.purchase("product-id", {
  optionKey: "credits-and-tickets",
  spendWalletsByCurrencyId: {
    [creditsCurrencyId]: creditsWalletId,
    [ticketsCurrencyId]: ticketsWalletId
  }
});
await business.purchases.list({ limit: 20 });
await business.quotes.list({ limit: 20 });
await business.subscriptions.create("plan-id", {
  idempotencyKey: "subscribe:user:plan",
  walletsByCurrencyId: {
    [creditsCurrencyId]: creditsWalletId
  }
});
await business.subscriptions.renew("subscription-id", {
  idempotencyKey: "provider:event:renewal"
});
await business.subscriptions.cancelAtPeriodEnd("subscription-id");

const hasPremium = await business.access.hasEntitlement("Premium");
const hasPremiumSubscription = await business.access.hasActiveSubscriptionInGroup("premium");
```
