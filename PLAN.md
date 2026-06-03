# PLAN - Refactor Minimaliste Foundry

## Objectif

Reduire le poids de la codebase sans casser l'architecture.

La direction globale est bonne :

- Core est un kernel.
- Auth, OAuth2, Business, Storage et Identity sont separes.
- Policies, ACL, actions, data, observability et governance sont transverses.
- Les modules declarent leurs ressources et actions.

Mais l'implementation commence a devenir lourde :

- certains fichiers portent trop de responsabilites;
- les routes metier supposent trop souvent `foundry-auth`;
- les helpers HTTP/action sont dupliques;
- les repositories data sont concentres dans de gros fichiers;
- `foundry-data` contient un adapter SQLite trop compact.

Ce plan vise a rendre la base plus lisible et plus maintenable avant d'ajouter `foundry-admin` et `foundry-privacy`.

## Principes

- Ne pas changer les concepts metier si ce n'est pas necessaire.
- Ne pas ajouter une abstraction juste pour faire joli.
- Preferer des petits fichiers par responsabilite claire.
- Garder les modules independants.
- Les modules peuvent exposer des routes utilisateur, mais ne doivent pas supposer que l'authentification vient obligatoirement de `foundry-auth`.
- Les decisions d'autorisation restent configurables par le developpeur via `ActionPipeline`, policies, ACL, checks et hooks.
- Les routes admin restent interdites dans les modules metier.

## Chantier 1 - Decoupler Les Routes De Foundry Auth

Probleme actuel :

Business, Storage et OAuth2 importent directement :

```ts
requireAuth
AuthenticationService
```

Cela force l'idee que les routes HTTP sont toujours protegees par `foundry-auth`.

Direction :

Creer un petit contrat HTTP generique :

```ts
interface HttpSubjectContext {
  subject: { type: string; id: string };
  actor?: { type: string; id: string };
  actorId?: string;
  sessionId?: string;
}

type HttpAuthGuard = express.RequestHandler;
type HttpSubjectResolver = (req: express.Request) => HttpSubjectContext;
```

Les modules recevront un adapter :

```ts
routes: {
  authGuard,
  subjectResolver
}
```

Le preset Identity branchera `foundry-auth`.

Benefices :

- Business peut marcher avec user, organization, API key ou service account.
- Storage peut etre reutilise hors Identity.
- Les modules ne connaissent plus la methode d'authentification.
- Policies/ACL restent les vrais points d'autorisation.

## Chantier 2 - Factoriser Les Helpers HTTP/Action

Probleme actuel :

Business, Storage et OAuth2 repetent :

- `actionContext(...)`;
- `sendActionInterruption(...)`;
- `isActionInterruption(...)`;
- `routeParam(...)`;
- `optionalString(...)`;
- `optionalInteger(...)`;
- `paginationFromQuery(...)`;
- conversion `user -> subject`.

Direction :

Creer des helpers transverses sans logique metier, probablement dans Core :

```txt
src/http/
  action-context.ts
  action-response.ts
  request-parsing.ts
  subject-context.ts
```

Ces helpers doivent rester bas niveau :

- pas de dependance Auth;
- pas de dependance Business/Storage/OAuth2;
- pas de logique de permission;
- uniquement parsing, context et reponse ActionPipeline.

## Chantier 3 - Splitter Foundry Business

Probleme actuel :

`packages/foundry-business/src/core/services.ts` contient trop de services dans un seul fichier.

Direction :

Creer une arborescence par bounded context :

```txt
packages/foundry-business/src/
  currencies/
    currency-service.ts
  wallets/
    wallet-service.ts
  ledger/
    ledger-service.ts
  inventory/
    inventory-service.ts
  entitlements/
    entitlement-service.ts
  grants/
    grant-service.ts
  products/
    product-service.ts
    purchase-service.ts
  subscriptions/
    subscription-service.ts
  promotions/
    coupon-service.ts
    gift-card-service.ts
  outbox/
    business-event-publisher.ts
    business-outbox-service.ts
  read-models/
    business-read-model-service.ts
  core/
    services.ts
```

`core/services.ts` deviendra un fichier d'assemblage/export, pas un fichier qui contient tout.

## Chantier 4 - Splitter Les Repositories Data

Probleme actuel :

Les fichiers suivants sont trop gros :

- `packages/foundry-business/src/infrastructure/data/repositories.ts`;
- `packages/foundry-auth/src/infrastructure/data/repositories.ts`.

Direction Business :

```txt
infrastructure/data/repositories/
  catalog.ts
  ledger.ts
  possession.ts
  commerce-flow.ts
  subscriptions.ts
  promotions.ts
  reliability.ts
  read-models.ts
  mappers.ts
  index.ts
```

Direction Auth :

```txt
infrastructure/data/repositories/
  users.ts
  credentials.ts
  sessions.ts
  events.ts
  totp.ts
  passkeys.ts
  backup-codes.ts
  flows.ts
  rate-limits.ts
  mappers.ts
  index.ts
```

Objectif :

- garder les contrats repositories dans les packages proprietaires;
- garder `foundry-data` comme infrastructure generique;
- rendre les adapters lisibles et testables.

## Chantier 5 - Splitter SQLite Data

Probleme actuel :

`packages/foundry-data/src/sqlite/sqlite-data.ts` contient store, repositories, migrations, SQL builders, mapping, cursor pagination et helpers SQLite.

Direction :

```txt
packages/foundry-data/src/sqlite/
  sqlite-data-store.ts
  sqlite-entity-repository.ts
  sqlite-migrations.ts
  sqlite-schema.ts
  sqlite-query-builder.ts
  sqlite-codec.ts
  sqlite-errors.ts
  sqlite-identifiers.ts
  index.ts
```

Ce chantier est utile, mais il doit etre fait prudemment parce que `foundry-data` est transverse.

## Chantier 6 - Routes Et Autorisations

Clarification :

Les modules peuvent exposer des routes utilisateur pretes a l'emploi.

Mais ces routes ne doivent pas decider seules :

- qui a le droit;
- pourquoi;
- selon quelle policy;
- selon quelle ACL;
- selon quel rate limit/captcha/check.

Les routes doivent :

1. extraire un subject;
2. construire un `ActionContext`;
3. appeler `runtime.actions.run(...)`;
4. appeler le service metier si l'action est autorisee;
5. retourner le resultat.

Le developpeur configure les actions :

```ts
createBusinessModule({
  actions: {
    "business.product.purchase": {
      policies,
      acl: "required",
      checks,
      hooks
    }
  }
});
```

## Chantier 7 - Metrics Et Aggregations Admin

Admin ne pourra pas deviner des aggregations metier uniquement depuis les ressources.

Direction future :

Enrichir Governance avec des descriptors plus executables :

```ts
readModels: [
  {
    key: "business.subscriptions.active",
    source: "repository.readModel",
    parameters: [...],
    pagination: true
  }
]

metrics: [
  {
    key: "business.ledger.volume",
    source: "runtime.action" | "repository.readModel" | "observability.metric",
    parameters: [...]
  }
]
```

Ce chantier est a definir avant `foundry-admin`, mais pas a implementer dans le refactor minimaliste sauf besoin direct.

## Ordre D'Implementation

1. Creer les helpers HTTP/action generiques.
2. Adapter Business, Storage et OAuth2 pour utiliser ces helpers.
3. Introduire `HttpAuthGuard` et `HttpSubjectResolver`.
4. Brancher les adapters Auth dans les modules via le preset/module options.
5. Splitter `foundry-business/src/core/services.ts`.
6. Splitter les repositories Business.
7. Splitter les repositories Auth.
8. Splitter `foundry-data/src/sqlite/sqlite-data.ts`.
9. Lancer `npm.cmd run typecheck`.
10. Lancer `npm.cmd test`.

## Validation

Les tests existants doivent rester verts :

```txt
npm.cmd run typecheck
npm.cmd test
```

Les tests d'architecture doivent continuer a verifier :

- Core ne connait pas les modules metier;
- les packages transverses ne dependent pas des modules metier;
- Storage ne contient pas de routes admin;
- OAuth2 reste subject-based;
- les modules passent leurs actions sensibles par `ActionPipeline`.
