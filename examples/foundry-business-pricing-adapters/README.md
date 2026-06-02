# Foundry Business pricing and payment adapter example

This example shows how to model product acquisition without putting Stripe, PayPal, Apple, or Google Play inside Foundry Business.

It demonstrates:

- internal wallet payments with multiple currencies ;
- alternative acquisition options ;
- external price references ;
- immutable payment quotes ;
- a fake payment provider adapter ;
- webhook verification ;
- idempotent Business settlement.

## Run

```bash
npm install
npm run dev
```

Open:

```txt
http://localhost:4200/example/catalog
http://localhost:4200/example/state
```

## Catalog

The example creates one product:

```txt
Premium Pack
```

It grants:

```txt
Premium entitlement for 30 days
```

It can be acquired with three options:

```txt
500 credits + 2 tickets
OR
100 gems
OR
$9.99 via fake card payment
```

In code, this is modeled as:

```ts
acquisitionOptions: [
  {
    key: "credits-and-tickets",
    requirements: [
      { type: "wallet.currency", currencyId: credits.id, amount: "500" },
      { type: "wallet.currency", currencyId: tickets.id, amount: "2" }
    ]
  },
  {
    key: "gems",
    requirements: [{ type: "wallet.currency", currencyId: gems.id, amount: "100" }]
  },
  {
    key: "card-usd",
    requirements: [{ type: "payment.price", priceRef: usdPrice.key }]
  }
]
```

## Internal wallet purchase

Spend credits and tickets:

```bash
curl -X POST http://localhost:4200/example/purchase/internal \
  -H "Content-Type: application/json" \
  -d "{\"optionKey\":\"credits-and-tickets\",\"idempotencyKey\":\"internal-1\"}"
```

Or choose gems instead:

```bash
curl -X POST http://localhost:4200/example/purchase/internal \
  -H "Content-Type: application/json" \
  -d "{\"optionKey\":\"gems\",\"idempotencyKey\":\"gems-1\"}"
```

For wallet-only options, Foundry Business does everything in one Business transaction:

- checks product and option policies ;
- debits the explicit wallets ;
- applies the product grants ;
- writes outbox events.

## External payment quote

Create a checkout:

```bash
curl -X POST http://localhost:4200/example/checkout \
  -H "Content-Type: application/json" \
  -d "{\"idempotencyKey\":\"checkout-1\"}"
```

The response contains:

```txt
status: payment_required
quote.amounts[0].amount: 999
quote.amounts[0].currencyCode: USD
checkout.redirectUrl: /example/fake-checkout?quoteId=...
```

At this point, no entitlement has been granted.

The quote is a snapshot. If the price reference changes later, this quote keeps the resolved amount it was created with.

## Fake webhook settlement

Take the `quote.id` from the checkout response, then simulate a provider webhook:

```bash
curl -X POST http://localhost:4200/example/webhook/fake-payment \
  -H "Content-Type: application/json" \
  -d "{\"quoteId\":\"QUOTE_ID\",\"eventId\":\"fake-event-1\",\"paid\":true}"
```

The fake adapter verifies the webhook and returns:

```ts
{
  quoteId,
  paid: true,
  idempotencyKey: "fake-payment:fake-event-1"
}
```

Then the app calls:

```ts
await business.services.purchases.settlePayment(verified.quoteId, {
  idempotencyKey: verified.idempotencyKey
});
```

Foundry Business:

- marks the quote as `completed` ;
- marks the purchase as `completed` ;
- applies product grants ;
- emits `quote.completed`, `purchase.completed`, and `product.purchased`.

The adapter never applies grants directly.

## Expire open quotes

```bash
curl -X POST http://localhost:4200/example/expire-quotes
```

Expired quotes become `expired`.

Their waiting purchases become `cancelled`.

The module emits:

```txt
quote.expired
purchase.failed
```

## Inspect state

```bash
curl http://localhost:4200/example/state
```

This returns:

- balances ;
- entitlements ;
- purchases ;
- quotes.

## Why this shape?

Foundry Business owns:

- product grants ;
- wallet debits ;
- quotes ;
- purchases ;
- settlement ;
- idempotency.

Payment adapters own:

- provider checkout creation ;
- webhook signature verification ;
- mapping provider events to `quoteId` and `idempotencyKey`.

That keeps payment providers replaceable without letting them bypass Business rules.
