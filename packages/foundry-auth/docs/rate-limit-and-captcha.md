# Rate limit et captcha

`foundry-security` fournit les primitives generiques. `foundry-auth` les consomme pour ses flows et garde des presets Auth prets a l'emploi.

Nouveau code generique :

```ts
import { CaptchaCheck, MemoryRateLimitStore, RateLimitCheck } from "foundry-security";
```

`foundry-auth` re-exporte encore ces types pour compatibilite, mais les modules non Auth devraient importer depuis `foundry-security`.

## SecurityCheck

Un check implemente :

```ts
interface SecurityCheck {
  name: string;
  evaluate(context: SecurityContext): Promise<SecurityDecision>;
}
```

Il peut :

- autoriser ;
- bloquer ;
- demander un challenge cote client.

## Rate limit par action

Les limites sont configurees par action, pas globalement.

Exemple :

```ts
const loginRateLimit = new RateLimitCheck({
  name: "login_rate_limit",
  store,
  capacity: 5,
  refillPeriodMs: 10 * 60 * 1000,
  key: (ctx) => [
    `login:ip:${ctx.ipAddress ?? "unknown"}`,
    `login:email:${ctx.email ?? "unknown"}`
  ]
});

const backupCodeRateLimit = new RateLimitCheck({
  name: "backup_codes_regenerate_rate_limit",
  store,
  capacity: 2,
  refillPeriodMs: 24 * 60 * 60 * 1000,
  key: (ctx) => `backup-codes:user:${ctx.actorId}`
});
```

Puis :

```ts
await createFoundryIdentityPreset({
  security: {
    policies: {
      "auth.login.password": [loginRateLimit],
      "security.backupCodes.regenerate": [backupCodeRateLimit]
    }
  }
});
```

## Token bucket

Le rate limit utilise un token bucket.

Chaque cle possede :

- une capacite maximale ;
- un rythme de remplissage ;
- un cout par action.

Le client ne fournit pas le token bucket. Les cles sont calculees cote serveur a partir du contexte :

- IP ;
- email normalise ;
- user id ;
- session id ;
- action ;
- metadata custom.

## Captcha adaptatif

Un captcha peut etre toujours actif, jamais actif, ou adaptatif.

Exemple :

```ts
const captcha = new CaptchaCheck({
  provider: turnstileProvider,
  shouldChallenge: async (ctx) => {
    if (ctx.metadata.riskScore >= 80) return "deny";
    if (ctx.metadata.failedAttempts >= 3) return "challenge";
    return "allow";
  }
});
```

Resultats possibles :

```txt
allow      -> le flow continue
challenge  -> le client affiche le captcha
deny       -> le flow s'arrete
```

## Turnstile

Cloudflare Turnstile est implemente comme provider captcha.

Le provider sait :

- creer un challenge public avec `siteKey` ;
- verifier le token Turnstile avec `secretKey`.

Le moteur de security checks ne depend pas directement de Turnstile. Il depend de l'interface `CaptchaProvider`.
