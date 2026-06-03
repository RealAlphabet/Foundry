# Integration serveur

Foundation Core peut etre demarre comme serveur autonome ou monte dans une API Express existante.

## Mode 1 : service autonome

Le plus simple est d'executer Foundation Core seul :

```bash
PORT=3000 DATABASE_PATH=foundation.sqlite ENCRYPTION_KEY_HEX=<32-byte-hex-key> npm run dev
```

Votre produit consomme alors l'API via HTTP :

```txt
https://auth.example.com/auth/login
https://auth.example.com/auth/me
https://auth.example.com/sessions
```

Ce mode est recommande si plusieurs produits doivent partager le meme socle utilisateur.

## Mode 2 : module embarque dans Express

Dans une API Express existante :

```ts
import express from "express";
import {
  CaptchaCheck,
  MemoryRateLimitStore,
  RateLimitCheck,
  TurnstileCaptchaProvider,
  requireAuth
} from "foundation-core";
import { createFoundryIdentityPreset } from "foundry-identity";

const app = express();
const rateLimitStore = new MemoryRateLimitStore();
const turnstile = new TurnstileCaptchaProvider({
  siteKey: process.env.TURNSTILE_SITE_KEY!,
  secretKey: process.env.TURNSTILE_SECRET_KEY!
});

const foundation = await createFoundryIdentityPreset({
  databasePath: process.env.DATABASE_PATH ?? "foundation.sqlite",
  encryptionKey: Buffer.from(process.env.ENCRYPTION_KEY_HEX!, "hex"),
  session: {
    ttlMs: 1000 * 60 * 60 * 24 * 14
  },
  security: {
    policies: {
      "auth.login.password": [
        new RateLimitCheck({
          store: rateLimitStore,
          capacity: 5,
          refillPeriodMs: 10 * 60 * 1000,
          key: (ctx) => [
            `login:ip:${ctx.ipAddress ?? "unknown"}`,
            `login:email:${ctx.email ?? "unknown"}`
          ]
        }),
        new CaptchaCheck({
          provider: turnstile,
          shouldChallenge: (ctx) =>
            Number(ctx.metadata.failedAttempts ?? 0) >= 3 ? "challenge" : "allow"
        })
      ],
      "security.backupCodes.regenerate": [
        new RateLimitCheck({
          store: rateLimitStore,
          capacity: 2,
          refillPeriodMs: 24 * 60 * 60 * 1000,
          key: (ctx) => `backup-codes:user:${ctx.actorId}`
        })
      ]
    }
  },
  oauth2: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!
    }
  }
});

app.use("/foundation", foundation.app);

app.get(
  "/api/private",
  requireAuth(foundation.services.auth),
  (req, res) => {
    res.json({
      userId: req.user!.id,
      sessionId: req.session!.id
    });
  }
);

app.listen(4000);
```

Pour un runtime sans Auth/OAuth2 preinstalle :

```ts
import { createFoundryKernel } from "foundation-core";

const foundry = createFoundryKernel({
  databasePath: "foundry.sqlite"
});

await foundry.register(createStorageModule(...));
```

Dans ce mode, les routes Foundation Core sont disponibles sous :

```txt
/foundation/auth/login
/foundation/auth/me
/foundation/sessions
/foundation/oauth2/connections
```

## Middleware d'authentification

Foundation Core expose deux middlewares Express :

```ts
requireAuth(authService)
optionalAuth(authService)
```

`requireAuth` :

- exige un header `Authorization: Bearer <token>` ;
- verifie le hash du token en base ;
- verifie que la session n'est pas expiree ou revoquee ;
- injecte `req.user` et `req.session`.

`optionalAuth` :

- tente d'authentifier la requete si un token est present ;
- laisse passer les requetes anonymes ;
- injecte `req.user` et `req.session` uniquement si le token est valide.

## Exemple de route metier protegee

```ts
app.post(
  "/api/projects",
  requireAuth(foundation.services.auth),
  async (req, res) => {
    const ownerId = req.user!.id;

    const project = await projects.create({
      ownerId,
      name: req.body.name
    });

    res.status(201).json({ project });
  }
);
```

La route metier depend de `req.user`, pas de SQLite ni d'un repository Foundation concret.

## Fermeture propre

Si Foundation Core est embarque, fermez la connexion SQLite lors de l'arret du processus :

```ts
process.on("SIGTERM", () => {
  foundation.close();
  process.exit(0);
});
```

## Remplacer SQLite plus tard

Le code metier Foundation Core depend des interfaces :

- `UserRepository`
- `SessionRepository`
- `PasswordCredentialRepository`
- `OAuthConnectionRepository`
- `TotpSecretRepository`
- `EventRepository`
- `NotificationRepository`

Pour passer a PostgreSQL ou MongoDB, ajoutez une implementation concrete dans `src/infrastructure/postgres` ou `src/infrastructure/mongo`, puis branchez-la dans une nouvelle factory.

Les services ne doivent pas changer.
