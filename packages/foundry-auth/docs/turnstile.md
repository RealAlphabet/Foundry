# Exemple Turnstile complet

L'exemple executable est disponible dans :

```txt
../examples/turnstile-express
```

Il montre :

- configuration serveur de `TurnstileCaptchaProvider` ;
- `CaptchaCheck` sur `auth.login.password` ;
- rate limit sur login et completion captcha ;
- completion du challenge ;
- relance du login avec `flowId`.

## Serveur

```ts
const turnstile = new TurnstileCaptchaProvider({
  siteKey: process.env.TURNSTILE_SITE_KEY!,
  secretKey: process.env.TURNSTILE_SECRET_KEY!
});
const flowManager = new MemoryAuthFlowManager();
const store = new MemoryRateLimitStore();

const globalAuthLimit = new RateLimitCheck({
  store,
  capacity: 10_000,
  refillPeriodMs: 60 * 1000,
  key: () => "auth:global"
});

const foundation = await createFoundryIdentityPreset({
  databasePath: "identity.sqlite",
  encryptionKey: Buffer.from(process.env.ENCRYPTION_KEY_HEX!, "hex"),
  security: {
    flowManager,
    captchaProviders: [turnstile],
    policies: {
      "auth.login.password": [
        globalAuthLimit,
        new RateLimitCheck({
          store,
          capacity: 20,
          refillPeriodMs: 10 * 60 * 1000,
          key: (ctx) => `login:account:${ctx.email ?? "unknown"}`
        }),
        new FlowConcurrencyCheck({
          flowManager,
          maxActive: 5,
          onOverflow: "cancel_oldest"
        }),
        new CaptchaCheck({
          provider: turnstile,
          shouldChallenge: () => "challenge"
        })
      ],
      "auth.flow.complete:captcha": [
        globalAuthLimit,
        new RateLimitCheck({
          store,
          buckets: (ctx) => [
            {
              key: `captcha:flow:${ctx.flowId}`,
              capacity: 5,
              refillPeriodMs: 5 * 60 * 1000
            },
            {
              key: `captcha:ip:${ctx.ipAddress ?? "unknown"}`,
              capacity: 50,
              refillPeriodMs: 10 * 60 * 1000
            }
          ],
          capacity: 1,
          refillPeriodMs: 1000
        })
      ]
    }
  }
});
```

## Client

Le client ne stocke pas le mot de passe dans le flow.

Sequence :

```txt
login(email, password)
  -> challenge_required(flowId, captcha)

completeChallenge(flowId, captchaToken)
  -> completed

login(email, password, { flowId })
  -> authenticated
```

Avec le SDK :

```ts
const result = await client.auth.login(email, password);

if (result.status === "challenge_required") {
  const captcha = result.challenges.find((challenge) => challenge.type === "captcha");
  const token = await renderTurnstile(captcha.siteKey);

  await client.auth.completeChallenge(result.flowId, {
    type: "captcha",
    provider: "turnstile",
    token
  });

  const authenticated = await client.auth.login(email, password, {
    flowId: result.flowId
  });
}
```
