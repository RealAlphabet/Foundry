# Foundry

Foundry est un socle TypeScript modulaire pour construire des produits sans recreer a chaque fois l'identite, les actions securisees, les donnees, les evenements, le business layer ou le storage.

Le package racine `foundation-core` est volontairement un kernel : il orchestre les modules, les actions, les routes, l'observabilite et les contrats transversaux. Il ne contient plus la logique Auth, OAuth2, Business ou Storage.

## Modules

| Package | Role | Documentation |
| --- | --- | --- |
| `foundation-core` | Kernel runtime, module registry, action pipeline, events HTTP basiques | [docs](docs/README.md) |
| `foundry-identity` | Preset qui compose Auth + OAuth2 | [docs](packages/foundry-identity/README.md) |
| `foundry-auth` | Users, credentials, sessions, TOTP, passkeys, backup codes, security flows | [docs](packages/foundry-auth/README.md) |
| `foundry-oauth2` | Providers OAuth2 multi-instances, linking, login policy | [docs](packages/foundry-oauth2/README.md) |
| `foundry-data` | Data layer declaratif, migrations, transactions, adapters | [docs](packages/foundry-data/README.md) |
| `foundry-security` | Checks, rate limit, captcha, flows et challenges transverses | [docs](packages/foundry-security/README.md) |
| `foundry-policy` | Policies configurables et evaluables par les modules | [docs](packages/foundry-policy/README.md) |
| `foundry-acl` | ACL/ABAC, resource loaders, rules | [docs](packages/foundry-acl/README.md) |
| `foundry-events` | Contrats EventBus, outbox, dispatcher | [docs](packages/foundry-events/README.md) |
| `foundry-observability` | Logger, metrics, tracer, health, diagnostics | [docs](packages/foundry-observability/README.md) |
| `foundry-governance` | Descriptors declaratifs pour Admin, Privacy, mutations, transitions et ressources sensibles | [docs](packages/foundry-governance/README.md) |
| `foundry-notifications` | Notifications, repositories et adapters de transport futurs | [docs](packages/foundry-notifications/README.md) |
| `foundry-business` | Currencies, wallets, ledger, products, plans, subscriptions, coupons, gift cards | [docs](packages/foundry-business/README.md) |
| `foundry-storage` | Buckets, objects, upload sessions, providers locaux/S3 compatibles | [docs](packages/foundry-storage/README.md) |
| `@foundation/client` | Client HTTP Identity | [docs](packages/client/README.md) |
| `foundry-business-client` | Client HTTP Business | [docs](packages/foundry-business-client/README.md) |
| `foundry-storage-client` | Client HTTP Storage | [docs](packages/foundry-storage-client/README.md) |

## Demarrage

```bash
npm install
npm run typecheck
npm test
npm run dev
```

Le serveur de developpement expose le preset Identity. Pour composer votre propre runtime :

```ts
import { createFoundryKernel } from "foundation-core";
import { createAuthModule } from "foundry-auth";
import { createOAuth2Module } from "foundry-oauth2";

const foundry = createFoundryKernel();

await foundry.register(createAuthModule({ encryptionKey }));
await foundry.register(createOAuth2Module({ encryptionKey, providers: [] }));
await foundry.start();
```

Pour un produit qui veut directement Auth + OAuth2 :

```ts
import { createFoundryIdentityPreset } from "foundry-identity";

const foundry = await createFoundryIdentityPreset({
  databasePath: "foundry.sqlite",
  encryptionKey,
  session: { ttlMs: 1000 * 60 * 60 * 24 * 14 }
});
```

## Documentation

Commencez par [l'index documentation](docs/README.md). Les guides detailles sont ranges dans le package qui porte la responsabilite concernee, afin d'eviter les docs globales qui vieillissent mal.

## Principes

- Core reste un kernel pur.
- Les modules declarent leurs actions, policies, ACL, data entities, health checks et diagnostics.
- Les operations sensibles passent par `ActionPipeline`.
- Les repositories sont abstraits derriere les packages metier.
- `foundry-data` fournit les primitives de schema, migration et transaction sans supposer que tout moteur est SQL.
- `foundry-governance` decrit ce qu'un module autorise a lire, modifier, transitionner, exporter ou anonymiser.
- SQLite reste l'adapter local par defaut, pas une dependance du domaine.
