# Foundry Business observability example

This example shows how to replace the default noop observability contracts with application-provided implementations.

It demonstrates:

- console logger ;
- console metrics ;
- console tracer ;
- health checks ;
- diagnostics ;
- a multi-repository Business transaction ;
- Business outbox events.

## Run

```bash
npm install
npm run dev
```

Open:

```txt
http://localhost:4100/example/health
http://localhost:4100/example/diagnostics
```

Trigger the multi-repository transaction:

```bash
curl -X POST http://localhost:4100/example/wallets \
  -H "Content-Type: application/json" \
  -d "{\"userId\":\"demo-user\"}"

curl -X POST http://localhost:4100/example/grant-starter \
  -H "Content-Type: application/json" \
  -d "{\"userId\":\"demo-user\",\"walletId\":\"wallet-id-from-previous-call\"}"
```

The route does this inside `business.repositories.transactions.run(...)`:

- creates or loads the `credits` currency ;
- verifies the explicit wallet belongs to the subject ;
- writes a ledger transaction with an idempotency key ;
- grants an entitlement ;
- writes an outbox event.

Watch the terminal output for:

- `[trace:start]` and `[trace:end]` ;
- `[metric:count]` ;
- `[metric:observe]` repository timings.

## Why noop by default?

Foundry runtime and Foundry Business must not force a vendor or runtime cost.

The default observability implementation does nothing so the framework can run without OpenTelemetry, Prometheus, Sentry, Datadog, or any other provider.

Applications opt in by passing their own contracts:

```ts
const foundry = await createFoundryIdentityPreset({
  databasePath: "foundry.sqlite",
  encryptionKey,
  observability: {
    logger,
    metrics,
    tracer,
    health,
    diagnostics
  }
});
```
