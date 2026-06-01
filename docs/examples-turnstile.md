# Exemple Turnstile complet

L'exemple executable est disponible dans :

```txt
examples/turnstile-express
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

const foundation = createFoundationCore({
  databasePath: "foundation.sqlite",
  encryptionKey: Buffer.from(process.env.ENCRYPTION_KEY_HEX!, "hex"),
  security: {
    captchaProviders: [turnstile],
    policies: {
      "auth.login.password": [
        new RateLimitCheck({
          store,
          capacity: 5,
          refillPeriodMs: 10 * 60 * 1000,
          key: (ctx) => [
            `login:ip:${ctx.ipAddress ?? "unknown"}`,
            `login:email:${ctx.email ?? "unknown"}`
          ]
        }),
        new CaptchaCheck({
          provider: turnstile,
          shouldChallenge: (ctx) => (ctx.flowId ? "allow" : "challenge")
        })
      ],
      "auth.flow.complete:captcha": [
        new RateLimitCheck({
          store,
          capacity: 5,
          refillPeriodMs: 5 * 60 * 1000,
          key: (ctx) => `captcha:flow:${ctx.flowId}`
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
