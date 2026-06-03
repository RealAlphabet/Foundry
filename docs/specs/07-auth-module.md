# Auth Module

## Objectif

Extraire l'auth hors du kernel.

`foundry-auth` devient responsable de l'identite applicative. Le kernel garde le runtime, l'action pipeline et les ports transversaux.

## Etat implementation

`packages/foundry-auth` existe et expose :

- `createAuthModule(options)` ;
- les actions auth declaratives ;
- les repositories SQLite auth ;
- les services auth ;
- les routes auth optionnelles.

Le package depend temporairement de `foundation-core` pour reutiliser les types, services et adapters existants. C'est une etape de transition : les nouvelles integrations doivent passer par `createAuthModule`, mais les imports historiques depuis Core restent disponibles.

## Responsabilites

- users ;
- sessions ;
- password credentials ;
- password policies ;
- auth flows ;
- TOTP ;
- passkeys ;
- backup codes ;
- session revocation ;
- security challenges.

## Actions

Actions declarees par le module :

```txt
auth.register
auth.login.password
auth.login.passkey
auth.session.revoke
auth.flow.complete
auth.flow.complete:captcha
auth.flow.complete:totp
auth.flow.complete:backup_code
auth.flow.complete:passkey
```

Actions ciblees a ajouter ensuite :

```txt
auth.totp.enable
auth.totp.disable
auth.passkey.register
auth.backup_codes.regenerate
```

Toutes les actions sensibles passent par action pipeline.

## Data

Entites :

- user ;
- session ;
- passwordCredential ;
- totpSecret ;
- passkeyCredential ;
- backupCode ;
- authFlow.

Ces entites doivent etre declarees via `foundry-data`.

Etat implementation : le module declare ses entites via `foundry-data` et ses repositories canoniques utilisent le `DataStore` fourni au runtime ou au module.

## Checks

Auth fournit des checks standards :

- rate limit login ;
- captcha adaptive ;
- account disabled ;
- TOTP required ;
- passkey challenge required ;
- flow concurrency.

Ces checks sont branches dans action pipeline.

## Routes

Routes auth pretes a l'emploi optionnelles :

```txt
/auth/register
/auth/login
/auth/login/passkey/start
/auth/login/passkey/complete
/sessions/*
/totp/*
/security/*
```

Le developpeur peut les desactiver.

```ts
import { createFoundryKernel } from "foundation-core";
import { createAuthModule } from "foundry-auth";

const foundry = createFoundryKernel({
  data: { store }
});

foundry.register(
  createAuthModule({
    encryptionKey,
    routes: { enabled: true },
    mount: {
      auth: "/auth",
      sessions: "/sessions",
      totp: "/totp",
      security: "/security"
    }
  })
);
```

Pour un produit qui veut seulement les services et ses propres routes :

```ts
foundry.register(
  createAuthModule({
    encryptionKey,
    routes: { enabled: false }
  })
);
```

Dans ce cas, le module enregistre quand meme ses actions, repositories et services dans le runtime.

## Options principales

```ts
createAuthModule({
  data,
  encryptionKey,
  routes: { enabled },
  mount,
  passwordPolicy,
  passkeys: {
    assertionVerifier
  },
  session: {
    ttlMs: 1000 * 60 * 60 * 24 * 30
  },
  methods: [
    customAuthMethodProvider
  ],
  security: {
    policies,
    registry,
    service,
    flowManager,
    captchaProviders,
    challengeTtlMs
  }
});
```

- `passwordPolicy` permet de brancher une politique custom ou les options de `SimplePasswordPolicy`.
- `passkeys.assertionVerifier` permet de fournir un verifier WebAuthn concret.
- `session.ttlMs` configure la duree de vie des sessions en millisecondes. Par defaut : 30 jours.
- `methods` permet d'enregistrer des `AuthMethodProvider` custom. Les providers built-in password sont ajoutes si le dev ne les remplace pas.
- `security.service` permet de remplacer completement le service de challenges.
- `security.policies`, `registry`, `flowManager` et `captchaProviders` permettent de composer rate limit, captcha, TOTP, backup codes et passkeys sans modifier les services metier.

## Relation avec OAuth2

Auth peut consommer OAuth2 pour login.

OAuth2 reste un module separe.

Auth decide de creer une session apres validation des policies OAuth2 login.

## Migration depuis l'etat actuel

Les sources bas niveau Auth vivent dans `foundry-auth`.

Cible :

- data declarations auth ;
- actions auth avec handlers specialises par operation sensible ;
- routes auth qui passent systematiquement par l'action pipeline ;
- SDK auth separe.

## Limites temporaires

- OAuth2 n'est pas inclus dans `foundry-auth`.
- Le point d'entree recommande est le module.
