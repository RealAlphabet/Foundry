# foundry-security

Primitives transverses de securite interactive pour Foundry.

Ce package ne connait pas les users, sessions, mots de passe, TOTP ou passkeys. Il fournit les briques bas niveau reutilisables par Auth, OAuth2, Business, Storage, Admin ou des routes applicatives :

- security checks ;
- rate limit token bucket ;
- captcha providers/checks ;
- flows de challenges ;
- challenges simples ou multiples ;
- concurrence de flows ;
- service de securite composable.

## Pourquoi ce package existe

`foundry-auth` a besoin de captchas, rate limits et flows multi-etapes, mais ces primitives ne sont pas specifiques a l'authentification.

Exemples :

- limiter `/storage/uploads` par subject ;
- demander un captcha avant un redeem de coupon ;
- bloquer un webhook trop bavard ;
- demander plusieurs challenges adaptatifs avant une action sensible.

Auth re-exporte encore certaines primitives pour compatibilite, mais les nouveaux imports generiques devraient venir de `foundry-security`.

## Exemple

```ts
import {
  CaptchaCheck,
  MemoryRateLimitStore,
  RateLimitCheck,
  SecurityPolicyRegistry,
  SecurityService
} from "foundry-security";

const rateLimits = new MemoryRateLimitStore();

const security = new SecurityService(
  new SecurityPolicyRegistry({
    "business.coupon.redeem": [
      new RateLimitCheck({
        store: rateLimits,
        capacity: 5,
        refillPeriodMs: 60_000,
        key: (ctx) => `coupon:${ctx.subjectKey ?? ctx.ipAddress ?? "anonymous"}`
      }),
      new CaptchaCheck({
        provider: turnstileProvider,
        shouldChallenge: (ctx) => ctx.metadata.risk === "high" ? "challenge" : "allow"
      })
    ]
  })
);
```

## Security Runtime Independant

`foundry-security` peut etre branche directement dans le kernel, sans installer `foundry-auth`.

```ts
import { createFoundryKernel } from "foundation-core";
import {
  SecurityService,
  SecurityPolicyRegistry,
  MemoryRateLimitStore,
  RateLimitCheck
} from "foundry-security";

const store = new MemoryRateLimitStore();
const uploadRateLimit = new RateLimitCheck({
  store,
  capacity: 20,
  refillPeriodMs: 60_000,
  key: (ctx) => `upload:${ctx.subjectKey ?? ctx.ipAddress ?? "anonymous"}`
});

const security = new SecurityService(new SecurityPolicyRegistry({
  "storage.object.create_upload": [uploadRateLimit],
  "business.coupon.redeem": [couponCaptcha]
}));

const foundry = createFoundryKernel({
  actions: { security }
});
```

`ActionPipeline` executera alors ces checks avant les policies, l'ACL, les checks d'action et le handler.

## Challenges Multiples

Un check peut retourner un seul challenge :

```ts
return {
  effect: "challenge",
  challenge: { type: "captcha", provider: "turnstile" }
};
```

Ou plusieurs challenges :

```ts
return {
  effect: "challenge",
  challenges: [
    { type: "captcha", provider: "turnstile" },
    { type: "custom", name: "device_trust" }
  ]
};
```

Pour collecter les challenges produits par plusieurs checks dans un meme flow :

```ts
const security = new SecurityService(
  registry,
  undefined,
  undefined,
  flowManager,
  [],
  [],
  { challengeMode: "collect_challenges" }
);
```

Le mode par defaut reste `first_required` pour garder un comportement predictible.

## Frontiere Avec Auth

Restent dans `foundry-auth` :

- verificateur TOTP ;
- verificateur backup code ;
- verificateur passkey ;
- politique de mot de passe ;
- emission de session.

Vivent dans `foundry-security` :

- `SecurityService` ;
- `SecurityPolicyRegistry` ;
- `SecurityFlowManager` ;
- `MemorySecurityFlowManager` ;
- `MemoryRateLimitStore` ;
- `RateLimitCheck` ;
- `CaptchaCheck` ;
- `FlowConcurrencyCheck`.
