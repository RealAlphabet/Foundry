# Roadmap Foundation Core

Ce document garde une trace des choix d'architecture et des prochaines etapes.

## Etat actuel

Foundation Core dispose maintenant de :

- une architecture separee domaine / services / repositories / infrastructure / API ;
- un MVP SQLite isole dans `src/infrastructure/sqlite` ;
- un SDK client `@foundation/client` ;
- un action pipeline Core expose via `foundry.actions` et `runtime.actions` ;
- un moteur de security policies par action ;
- des `SecurityCheck` composables ;
- un rate limit token bucket ;
- un provider Cloudflare Turnstile ;
- un systeme de flows court terme via `AuthFlowManager` ;
- une policy de mot de passe injectable ;
- une policy de mot de passe simple fournie par defaut ;
- un exemple Turnstile dans `examples/turnstile-express`.

Le code metier ne depend pas directement de SQLite.

## Priorite structurante : Foundry Platform Spec

Une passe de specification plateforme a ete ajoutee dans :

```txt
docs/specs/
```

Elle cadre le futur decoupage et doit devenir la reference avant tout gros refactor de code :

- `foundry-kernel` ;
- `foundry-data` ;
- `foundry-policy` ;
- `foundry-acl` ;
- `foundry-observability` ;
- `foundry-auth` ;
- `foundry-oauth2` ;
- `foundry-business` ;
- `foundry-storage` ;
- `foundry-admin`.

Documents de reference :

1. `docs/specs/00-platform-overview.md` : vision globale, dependances autorisees, ordre de migration.
2. `docs/specs/01-runtime-kernel.md` : runtime minimal, registries, lifecycle, routes optionnelles.
3. `docs/specs/02-module-contract.md` : contrat commun pour les modules Foundry.
4. `docs/specs/03-action-pipeline.md` : pipeline d'action commun pour checks, policies, hooks, transactions et observabilite.
5. `docs/specs/04-data-layer.md` : couche data declarative, repositories, transactions, migrations et tests de contrat.
6. `docs/specs/05-policy-and-acl-boundary.md` : separation entre policies composables et ACL/ABAC.
7. `docs/specs/06-observability.md` : logger, metrics, tracing, health checks, diagnostics.
8. `docs/specs/07-auth-module.md` : extraction future du module Auth.
9. `docs/specs/08-oauth2-module.md` : providers OAuth2, comptes lies, policies de login/link.
10. `docs/specs/09-business-module.md` : migration Business vers les contrats plateforme.
11. `docs/specs/10-storage-module.md` : futur Storage avec providers S3/custom et policies.
12. `docs/specs/11-admin-module.md` : cadrage Admin sans l'implementer dans Business.

Le prochain gros refactor doit suivre ces specs avant d'ajouter de nouveaux modules lourds. En particulier, il faut eviter de recoder un provider SQLite complet dans chaque package : les modules doivent declarer leurs donnees et consommer `foundry-data`.

Ordre recommande :

1. valider les specs comme contrat de migration ;
2. stabiliser `foundry-data` avec SQLite, transactions et tests de contrat ;
3. extraire policy et observability en packages transversaux ;
4. extraire auth et oauth2 sans casser les checks existants ;
5. migrer progressivement Business sur `foundry-data` et l'action pipeline ;
7. construire Storage sur ces contrats ;
8. garder Admin hors des modules metier, comme couche d'operation.

Etat `foundry-data` :

- package `packages/foundry-data` cree ;
- DSL `defineEntity` / `field` ;
- adapter SQLite ;
- migrations idempotentes ;
- repositories generiques ;
- transactions racines serialisees et savepoints imbriques ;
- pagination cursor-based ;
- contract tests reutilisables ;
- documentation `docs/foundry-data.md` ;
- exemple `examples/foundry-data-sqlite`.

## Principes retenus

### Mot de passe

Le client envoie le mot de passe via HTTPS.

Le serveur applique Argon2id et stocke uniquement le hash.

On n'envoie pas `argon2(password)` depuis le client, car ce hash deviendrait alors un secret rejouable et donc pratiquement un mot de passe.

### Security checks

Un check peut retourner :

```ts
allow
deny
challenge
```

Cela permet :

- rate limit ;
- blocage compte ;
- captcha adaptatif ;
- challenge TOTP ;
- challenge backup code ;
- challenge passkey ;
- challenge custom.

### Flows

Un flow represente une transaction courte cote serveur.

Exemples :

- login avec captcha ;
- login avec TOTP ;
- regeneration de backup codes ;
- ajout de passkey apres TOTP.

Un flow contient :

- une action ;
- un sujet (`subjectKey`) ;
- les challenges attendus ;
- les challenges completes ;
- une expiration ;
- un nombre de tentatives ;
- un statut.

Le flow ne doit jamais stocker le mot de passe.

## Clarification : `completeChallenge`

`completeChallenge` doit rester une entree generique.

Le client ne devrait pas appeler une route differente pour chaque type de challenge. Il doit pouvoir faire :

```txt
POST /auth/challenges/:flowId/complete
```

avec :

```json
{
  "type": "captcha",
  "provider": "turnstile",
  "token": "..."
}
```

ou plus tard :

```json
{
  "type": "totp",
  "token": "123456"
}
```

ou :

```json
{
  "type": "passkey",
  "payload": {
    "assertion": {}
  }
}
```

Ce que signifie "specialiser par type" :

- garder une API generique ;
- mais ne pas verifier tous les challenges avec une logique generique trop naive.

Aujourd'hui, captcha est bien verifie via un `CaptchaProvider`.

Mais pour les autres types, il faudra des verificateurs dedies :

```ts
interface ChallengeVerifier {
  type: string;
  verify(input, flow, context): Promise<boolean>;
}
```

Exemples :

- `CaptchaChallengeVerifier` appelle `CaptchaProvider.verify(...)` ;
- `TotpChallengeVerifier` appelle `TotpService.verify(...)` ;
- `BackupCodeChallengeVerifier` verifie un code de sauvegarde hashe et le consomme ;
- `PasskeyChallengeVerifier` verifie l'assertion WebAuthn ;
- `CustomChallengeVerifier` laisse le projet consommateur brancher sa logique.

Donc oui : `completeChallenge` reste le point d'entree generique.

La specialisation est interne, au niveau du verifier appele selon `challenge.type`.

## Clarification : policy de concurrence des flows

Le probleme :

Un utilisateur ou un attaquant peut essayer de creer beaucoup de flows :

```txt
login captcha flow 1
login captcha flow 2
login captcha flow 3
...
```

Cela peut poser plusieurs problemes :

- consommation memoire/base ;
- confusion cote client ;
- contournements involontaires ;
- multiplication des tentatives ;
- UX bizarre si plusieurs onglets sont ouverts.

Aujourd'hui, `MemoryAuthFlowManager` supporte deja une strategie simple :

```ts
reuse
replace
```

Mais il faut rendre cela plus configurable par action.

Exemples de strategies utiles :

### `reuse`

S'il existe deja un flow actif pour la meme action et le meme sujet, on retourne le meme flow.

Utile pour :

- captcha login ;
- TOTP login ;
- eviter de creer 15 flows identiques si l'utilisateur double-clique.

### `replace`

Un nouveau flow annule l'ancien.

Utile pour :

- recommencer un flow proprement ;
- reset d'un challenge devenu incoherent cote client.

### `deny_if_active`

Si un flow existe deja, on refuse la creation d'un nouveau.

Utile pour :

- actions tres sensibles ;
- regeneration de backup codes ;
- ajout de passkey.

### Limites complementaires

La concurrence de flows ne remplace pas le rate limit.

Il faut pouvoir configurer les deux :

```ts
"auth.flow.create": [
  rateLimit(...)
]
```

et :

```ts
flowConcurrency: {
  "auth.login.password": "reuse",
  "security.backupCodes.regenerate": "deny_if_active",
  "security.passkeys.register": "deny_if_active"
}
```

## Clarification : zxcvbn

`zxcvbn` est une librairie d'estimation de robustesse de mot de passe.

Elle ne se contente pas de compter :

- longueur ;
- majuscules ;
- chiffres ;
- symboles.

Elle detecte aussi des schemas faibles :

- mots courants ;
- prenoms ;
- dates ;
- sequences clavier ;
- substitutions previsibles comme `p@ssw0rd` ;
- repetitions ;
- patterns connus.

Exemples :

```txt
Password123!       semble complexe mais est faible
correct horse ...  peut etre beaucoup plus fort
```

Dans Foundation Core, on a actuellement une estimation simple d'entropie.

La prochaine etape serait de permettre une strategy :

```ts
interface PasswordStrengthEstimator {
  estimate(password, context): Promise<PasswordStrengthResult>;
}
```

Puis fournir :

- `SimpleEntropyEstimator` ;
- `ZxcvbnPasswordEstimator` optionnel.

Ainsi le coeur ne depend pas obligatoirement de `zxcvbn`, mais le developpeur peut l'utiliser.

## Les 8 etapes d'implementation

### 1. Persistance des flows - implemente

Ajouter `SQLiteAuthFlowManager`.

Objectif :

- ne plus perdre les flows au redemarrage ;
- supporter plusieurs instances avec un stockage partage ;
- permettre expiration, completion et consommation de flows de maniere durable.

### 2. Persistance des rate limits - implemente

Ajouter `SQLiteRateLimitStore`.

Objectif :

- eviter que les limites soient seulement en memoire ;
- permettre des buckets globaux, par compte, par IP et par flow ;
- garder `consumeMany` pour evaluer plusieurs buckets ensemble.

### 3. Challenge verifiers dedies - implemente

`completeChallenge` reste generique.

Mais la verification interne doit etre specialisee :

- captcha -> provider captcha ;
- TOTP -> `TotpService` ;
- backup code -> service backup code, avec consommation unique ;
- passkey -> verifier WebAuthn injectable ;
- custom -> verifier fourni par le developpeur.

### 4. Backup codes - implemente MVP

Regles :

- TOTP actif requis ;
- codes visibles une seule fois ;
- stockage hashe ;
- consommation unique ;
- regeneration invalide les anciens ;
- regeneration protegee par policies.

### 5. Passkeys - implemente MVP extensible

Regles :

- TOTP actif requis pour ajouter une passkey ;
- challenge TOTP recent gere par policy ;
- passkey suffisante comme login complet ;
- listing / rename / delete ;
- TOTP non desactivable tant que des passkeys existent.

L'adapter `SimpleWebAuthnPasskeyAssertionVerifier` est fourni. Il charge `@simplewebauthn/server` comme peer dependency optionnelle et ne bypass pas les checks Foundation Core : il est appele uniquement dans `completeChallenge`, apres les policies de completion du flow.

### 6. TOTP lifecycle - implemente MVP

Ajouter :

- etat TOTP ;
- desactivation refusee si passkeys ou backup codes actifs ;
- verifiers TOTP pour challenges.

### 7. Presets DX - implemente

Fournir des presets reutilisables :

- rate limit auth global ;
- rate limit login par compte ;
- rate limit completion par flow ;
- concurrence login a 5 flows actifs ;
- captcha Turnstile.

Le developpeur peut utiliser les presets ou composer ses propres checks.

### 8. Tests et documentation - implemente MVP

Ajouter :

- tests de flow expire / consomme / mauvaise action ;
- tests rate limit shared buckets ;
- tests password policy ;
- docs API et exemples a jour.

## Details techniques retenus

### Flow concurrency check

La concurrence de flows reste un check composable, pas une configuration rigide.

```ts
const loginFlowConcurrency = new FlowConcurrencyCheck({
  flowManager,
  maxActive: 5,
  onOverflow: "cancel_oldest"
});
```

Le developpeur peut partager librement les memes limites et checks entre plusieurs flows.

### RateLimitStore persistant

Ajouter :

- `SQLiteRateLimitStore` pour MVP ;
- `RedisRateLimitStore` plus tard.

# Roadmap Foundry Business

Foundry Business est un package independant au-dessus de Foundry Core.

Il fournit les primitives metier reutilisables :

- valeur : currencies, wallets, balances, ledger ;
- possession : inventory ;
- droits : entitlements ;
- packaging : products, plans, subscriptions ;
- promotions : coupons et gift cards.

Il ne connait pas Stripe, PayPal, Apple, Google Play ou un provider de paiement specifique.

## Separation des responsabilites

La direction cible est :

- Foundry Core repond a : qui est l'utilisateur ?
- Foundry Business repond a : que possede-t-il et quels droits a-t-il ?
- Foundry Admin repondra a : comment opere-t-on le systeme ?

Cette separation est importante.

Foundry Business ne doit pas absorber l'administration, les providers de paiement ou des logiques produit trop specifiques.

## Etat actuel

Foundry Business dispose maintenant de :

- un package `packages/foundry-business` ;
- un package `packages/foundry-business-client` ;
- une integration module via `foundry.register(createBusinessModule(...))` ;
- repositories abstraits ;
- MVP SQLite ;
- currencies, wallets, balances et ledger ;
- inventory definitions et instances ;
- entitlements ;
- products, plans, subscriptions ;
- acquisition options pour acheter un produit via wallet interne ou quote externe ;
- settlement idempotent des purchases apres confirmation provider ;
- expiration des quotes ouvertes ;
- lifecycle subscriptions : renew, cancel now, cancel at period end, expire ;
- pagination cursor-based sur subscriptions, purchases et quotes ;
- repository contract tests reutilisables pour preparer PostgreSQL/MongoDB ;
- coupons et gift cards ;
- un moteur de grants partage ;
- des policies metier configurables par product, plan, coupon et gift card ;
- un SDK client minimal ;
- des evenements metier sur les actions principales.

Le code metier ne depend pas directement de SQLite.

## Principes retenus

### Valeur

Les balances ne doivent jamais etre modifiees directement.

Toute mutation de valeur passe par le ledger.

Les montants doivent rester des entiers en unite mineure :

```txt
EUR decimals=2
"1050" => 10.50 EUR

BTC decimals=8
"123456789" => 1.23456789 BTC
```

Le ledger ne doit jamais accepter de flottants JavaScript.

### Possession

L'inventory represente des objets possedes.

Elle ne doit pas devenir un systeme de droits.

Elle doit aussi rester volontairement minimale.

Le risque est de transformer progressivement l'inventory en moteur de jeu complet :

- stackables avances ;
- consumables ;
- expiration ;
- trading ;
- crafting ;
- economie secondaire.

Ces sujets doivent rester hors du coeur tant qu'ils ne sont pas des primitives communes.

Le coeur doit rester limite a :

- definition ;
- instance ;
- owner ;
- quantity ;
- metadata ;
- revoke.

Exemples :

- badge ;
- ticket ;
- cle externe ;
- objet virtuel.

### Droits

Les entitlements representent les permissions ou avantages actifs.

Exemples :

- `Premium` ;
- `ApiAccess` ;
- `CanCreateProjects`.

Un produit, un plan ou un coupon peut accorder des entitlements via le moteur de grants.

### Grants

Le `GrantService` est la primitive d'application des avantages.

Il permet de reduire plusieurs concepts :

- product ;
- subscription ;
- coupon ;
- gift card.

a une meme operation :

```ts
GrantService.apply(subjectId, grants, context)
```

Le moteur de grants doit rester petit et deterministe.

Il applique des avantages.

Il ne decide pas si l'action est autorisee : ce role appartient aux policies.

### Acquisition

Un produit ne porte plus seulement des grants.

Il peut aussi porter des options d'acquisition :

```ts
acquisitionOptions: [
  {
    key: "credits-and-tickets",
    requirements: [
      { type: "wallet.currency", currencyId: creditsId, amount: "500" },
      { type: "wallet.currency", currencyId: ticketsId, amount: "2" }
    ]
  },
  {
    key: "gems",
    requirements: [{ type: "wallet.currency", currencyId: gemsId, amount: "100" }]
  },
  {
    key: "card-usd",
    requirements: [{ type: "payment.price", priceRef: "premium.monthly.usd" }]
  }
]
```

Principe retenu :

- `Product` decrit ce que l'utilisateur obtient ;
- `AcquisitionOption` decrit comment il peut l'obtenir ;
- `wallet.currency` debite une currency interne via ledger ;
- `payment.price` cree une quote et attend un settlement externe ;
- les montants restent des strings en unite mineure ;
- aucun provider de paiement n'entre dans Foundry Business.

Pour une option wallet-only, `products.purchase(...)` debite et applique les grants dans une meme transaction.

Pour une option contenant `payment.price`, `products.purchase(...)` retourne `payment_required` avec une quote snapshottee.

Le settlement provider est separe :

- l'adapter provider verifie le paiement ;
- Business recoit `settlePayment(quoteId, idempotencyKey)` ;
- Business applique les grants ;
- Business marque quote et purchase comme completed.

Les providers ne doivent jamais appliquer les grants eux-memes.

### Conditions

Les conditions metier doivent rester externes aux entites.

Une entite porte des references configurees :

```ts
policies: {
  mode: "all",
  refs: [
    { name: "coupon.max-redemptions-per-subject", config: { limit: 1 } }
  ]
}
```

Le code vit dans une registry :

```ts
business.services.policies.register(...)
```

Cela garde les entites serialisables, testables et portables entre SQLite, PostgreSQL et MongoDB.

## Points a clarifier ou modifier

### 1. SubjectReference - implemente

Aujourd'hui beaucoup de modeles utilisent `subjectId` ou `ownerId` comme simple string.

C'est suffisant pour le MVP, mais trop limite pour les futurs produits.

On voudra rapidement representer :

```ts
{ type: "user", id: "..." }
{ type: "organization", id: "..." }
{ type: "team", id: "..." }
{ type: "project", id: "..." }
```

Ajouter une primitive :

```ts
interface SubjectReference {
  type: string;
  id: string;
}
```

Puis migrer progressivement :

- `Wallet.ownerId` vers `owner: SubjectReference` ;
- `Entitlement.subjectId` vers `subject: SubjectReference` ;
- `Subscription.subjectId` vers `subject: SubjectReference` ;
- `CouponRedemption.subjectId` vers `subject: SubjectReference` ;
- contexts de policies.

Garde-fou :

- conserver une representation serialisable et indexable ;
- eviter les objets subject complets dans les entites ;
- stocker une reference, pas une copie de l'utilisateur ou de l'organisation.

Pour SQLite MVP, on peut stocker :

```txt
subject_type TEXT
subject_id TEXT
```

et indexer les deux.

### 2. PlanGroup - implemente via `groupKey`

Les plans vont naturellement se regrouper :

```txt
Premium Monthly
Premium Yearly
Premium Lifetime
```

Ces plans representent souvent la meme famille d'offre.

Ajouter une notion :

```ts
Plan {
  groupKey?: string;
}
```

ou plus tard :

```ts
PlanGroup {
  id;
  key;
  displayName;
}
```

Cas d'usage :

- empecher deux subscriptions actives dans le meme groupe ;
- passer de monthly a yearly ;
- appliquer une policy sur une famille de plans ;
- afficher un pricing propre ;
- gerer des plans legacy.

Policies rendues possibles :

- `plan.only-one-active-per-group` ;
- `subject.has-active-subscription-in-group` ;
- `subject.not-has-active-subscription-in-group`.

Choix recommande :

- ajouter `groupKey?: string` en premier ;
- ne creer `PlanGroup` comme entite que si on a besoin de metadata, ordre d'affichage, visibility ou lifecycle.

### 3. Montants et decimals - implemente MVP strict

Ajouter une couche `Amount` stricte :

- `parseAmount(displayAmount, currency)` ;
- `formatAmount(minorAmount, currency, displayOptions)` ;
- `assertMinorUnitAmount(amount)` ;
- `addMinorUnits(a, b)` ;
- validation stricte des grants currency ;
- validation stricte des `priceAmount`, `prepaidValue`, `amountOff`.

Regles :

- stockage en string entiere canonique ;
- calcul en `BigInt` ;
- pas de notation scientifique ;
- pas de `NaN` ;
- pas de `Infinity` ;
- pas d'arrondi implicite ;
- limite configurable de taille pour eviter abus et DoS.

### 4. Transactions metier et unit of work - implemente MVP SQLite

Aujourd'hui le ledger SQLite est transactionnel, mais certaines operations metier orchestrent plusieurs repositories.

Exemples :

- redemption coupon ;
- redemption gift card ;
- creation subscription + grants ;
- grant product + ledger + inventory + entitlements.

Il faut introduire une abstraction transactionnelle :

```ts
business.transaction.run(async (tx) => {
  await tx.coupons.recordRedemption(...);
  await tx.grants.apply(...);
});
```

Objectif :

- atomicite sur les operations multi-repositories ;
- meme contrat pour SQLite, PostgreSQL et MongoDB ;
- pas de dependance metier a SQLite ;
- possibilite future d'outbox transactionnelle.

### 5. Clarifier `CouponEffect` - implemente via processors

Aujourd'hui `CouponEffect` contient :

- `grant` ;
- `discount` ;
- `duration`.

Mais seul `grant` est reellement applique.

Deux chemins possibles :

#### Option A - MVP strict

Retirer temporairement `discount` et `duration`.

Le coupon devient seulement :

```ts
Coupon {
  grants: Grant[]
}
```

Avantage : aucune fausse promesse API.

#### Option B - Effect engine

Garder `effects`, mais creer un moteur dedie :

```ts
CouponEffectProcessor {
  type: string;
  apply(ctx, effect): Promise<void>;
}
```

Foundry Business fournit :

- `grant` ;
- plus tard `subscription.duration.extend` ;
- plus tard `checkout.discount.apply`.

Avantage : extensible pour checkout et providers futurs.

Choix recommande : Option B, mais marquer `discount` et `duration` comme non actifs tant que les processors ne sont pas implementes.

### 6. Inventory minimal et extensible - priorite moyenne

Ne pas ajouter directement dans le coeur :

- trading ;
- crafting ;
- marketplaces ;
- equipements ;
- loot tables ;
- durabilite ;
- systemes de rarete complexes.

Si ces besoins apparaissent, creer des modules au-dessus :

```txt
foundry-inventory-trading
foundry-inventory-crafting
foundry-game-economy
```

Foundry Business doit seulement fournir la possession de base.

### 7. Policies metier fournies par defaut - implemente MVP

Ajouter des policies standards :

- `coupon.max-redemptions-total` ;
- `coupon.max-redemptions-per-subject` ;
- `coupon.valid-period` ;
- `subject.has-entitlement` ;
- `subject.not-has-entitlement` ;
- `subject.has-active-subscription` ;
- `subject.not-has-active-subscription` ;
- `plan.only-one-active-per-subject` ;
- `product.requires-entitlement`.

Le developpeur doit pouvoir les utiliser sans recoder les cas classiques.

### 8. Read models et APIs admin - priorite moyenne

Les routes actuelles sont orientees utilisateur.

Il faudra probablement un module `foundry-admin` ou une couche admin separee pour :

- creer currencies ;
- creer products ;
- creer plans ;
- creer coupons ;
- creer gift cards ;
- consulter ledger ;
- consulter redemptions ;
- revoquer entitlements ;
- corriger ou compenser une transaction.

Foundry Business doit fournir les services et repositories.

Foundry Admin pourra fournir les ecrans et routes admin.

### 9. Subscriptions lifecycle - implemente MVP

Ajoute :

- renouvellement ;
- expiration ;
- annulation immediate ;
- annulation en fin de periode ;
- events `subscription.renewed`, `subscription.expired`, `subscription.cancelled`, `subscription.cancel_at_period_end` ;
- idempotence sur renewal ;
- worker/service `expireDue`.

Les providers de paiement ne doivent jamais modifier directement les entitlements.

Ils doivent appeler le service Business.

### 10. Ledger avance - priorite moyenne

Ajouter :

- transactions equilibrees optionnelles ;
- compensation au lieu de suppression ;
- reference idempotency key ;
- audit des causes ;
- listage pagine ;
- index par wallet, currency, reference ;
- prevention des balances negatives configurable par currency ou wallet.

Exemples :

```ts
ledger.transact({
  idempotencyKey: "stripe_event_xxx",
  entries: [...]
});
```

### 11. Idempotence - implemente MVP

Les actions externes doivent pouvoir etre rejouees sans double effet.

Exemples :

- webhook provider recu deux fois ;
- retry HTTP ;
- worker relance ;
- client qui double-clique.

Ajouter une primitive :

```ts
IdempotencyRepository
```

et un helper :

```ts
business.idempotency.run(key, async () => ...)
```

### 12. SDK client - MVP enrichi

Ajoute :

- pagination cursor-based sur subscriptions, purchases et quotes ;
- lifecycle subscriptions : create, renew, cancel now, cancel at period end ;

Reste a completer :

- filtres ;
- erreurs typees ;
- helpers amount ;
- business policies lisibles ;
- clients admin separes des clients user.

### 12bis. Repository contract tests - implemente SQLite

Ajoute :

```txt
tests/contracts/business-repository-contracts.ts
```

SQLite applique ce contrat via :

```txt
tests/foundry-business-sqlite-contract.test.ts
```

Ces tests verifient :

- rollback transactionnel ;
- idempotence ledger ;
- prevention des balances negatives ;
- pagination cursor scoped by subject ;
- lifecycle subscriptions persiste.

Les futurs adapters PostgreSQL/MongoDB devront passer le meme contrat.

### 13. Settlement et payment adapters - settlement implemente, adapters a venir

La couche acquisition prepare les paiements externes et finalise maintenant un achat provider via settlement idempotent.

Implemente :

- service `purchases.settlePayment(...)` ;
- quote `completed` ;
- purchase `completed` ;
- grants appliques apres confirmation provider ;
- quote expiree refusee au settlement ;
- worker `purchases.expireOpenQuotes(...)` ;
- events `quote.created`, `quote.completed`, `quote.expired`, `purchase.created`, `purchase.payment_required`, `purchase.completed`, `purchase.failed`.

Prochaines etapes :

- fournir des adapters separes : Stripe, PayPal, Apple, Google Play ;
- definir les exemples webhook complets par provider ;
- ajouter une reconciliation provider periodique ;
- ajouter un ecran admin pour purchases/quotes bloquees.

Regle importante :

Les adapters de paiement ne doivent jamais appliquer eux-memes les grants.

Ils doivent seulement valider le paiement provider et appeler le service Business de settlement.

### 14. Migration PostgreSQL / MongoDB - priorite basse apres stabilisation

Avant d'ajouter un moteur :

- stabiliser les contrats repositories ;
- stabiliser transactions et idempotence ;
- stabiliser amount ;
- ajouter tests de contrat repository.

Ensuite seulement :

- `PostgresBusinessPersistence` ;
- `MongoBusinessPersistence`.

# Roadmap Observability et Monitoring

L'observabilite doit etre transversale a Foundry Core et Foundry Business.

Elle ne doit pas etre un amas de `console.log`, ni une dependance obligatoire a un outil precis.

## Objectif

Permettre au developpeur de brancher :

- logs ;
- metrics ;
- traces ;
- audit ;
- health checks ;
- diagnostics ;
- performance profiling ;
- alerting ;
- monitoring metier.

Sans imposer un provider.

Exemples de providers futurs :

- OpenTelemetry ;
- Prometheus ;
- Grafana ;
- Sentry ;
- Datadog ;
- Cloudflare Analytics ;
- provider maison.

## Principe d'architecture

Ajouter un module d'observabilite generique :

```ts
FoundryObservability {
  logger: Logger;
  metrics: MetricsSink;
  tracer: Tracer;
  health: HealthCheckRegistry;
  diagnostics: DiagnosticsRegistry;
}
```

Foundry Core expose les contrats.

Les modules utilisent uniquement les contrats.

Les adapters concrets vivent dans des packages separes :

```txt
foundry-observability-opentelemetry
foundry-observability-prometheus
foundry-observability-sentry
```

## Contrats proposes

### Logger

```ts
interface Logger {
  debug(event: LogEvent): void;
  info(event: LogEvent): void;
  warn(event: LogEvent): void;
  error(event: LogEvent): void;
}
```

Les logs doivent etre structures :

```ts
{
  message: "Coupon redeemed",
  module: "foundry-business",
  action: "coupon.redeem",
  subjectId,
  couponId,
  requestId
}
```

### Metrics

```ts
interface MetricsSink {
  increment(name: string, value?: number, tags?: Record<string, string>): void;
  observe(name: string, value: number, tags?: Record<string, string>): void;
  gauge(name: string, value: number, tags?: Record<string, string>): void;
}
```

Exemples :

```txt
foundry.auth.login.attempts
foundry.auth.login.denied
foundry.security.challenge.completed
foundry.business.ledger.transactions
foundry.business.coupon.redeemed
foundry.business.policy.denied
foundry.repository.query.duration_ms
```

### Tracing

```ts
interface Tracer {
  startSpan(name: string, attributes?: Record<string, unknown>): Span;
}
```

Les services peuvent creer des spans :

```txt
auth.login
security.policy.evaluate
business.policy.evaluate
business.ledger.transact
repository.sqlite.query
eventbus.emit
```

### Health checks

```ts
interface HealthCheck {
  name: string;
  check(): Promise<HealthCheckResult>;
}
```

Exemples :

- SQLite reachable ;
- event bus writable ;
- rate limit store reachable ;
- captcha provider reachable ;
- mail provider reachable ;
- outbox backlog acceptable.

### Diagnostics

Les diagnostics ne sont pas seulement "healthy/unhealthy".

Ils donnent des infos utiles pour un dashboard admin :

- nombre de flows actifs ;
- outbox pending ;
- derniers event handler errors ;
- taille approximative des tables critiques ;
- nombre de rate limit buckets actifs ;
- latence moyenne repository ;
- nombre de policies denies par action.

## Composition

L'observabilite doit etre composable comme le reste :

```ts
const foundry = createFoundry({
  observability: createObservability({
    logger,
    metrics,
    tracer,
    health
  })
});

foundry.register(createBusinessModule(...));
```

Chaque module peut enregistrer :

- ses metrics ;
- ses health checks ;
- ses diagnostics ;
- ses hooks d'instrumentation.

## Performance

L'observabilite doit aider la performance sans ralentir le coeur.

Regles :

- sinks non bloquants par defaut ;
- sampling possible pour traces ;
- tags limites et controles ;
- pas de payload sensible dans les metrics ;
- pas de logs de secrets ;
- aggregation possible ;
- backpressure explicite ;
- option `noop` par defaut.

## Optimisations futures

### Event outbox - implemente MVP Business

Aujourd'hui les events sont emis via l'event bus.

Pour la production, il faudra une outbox transactionnelle :

```txt
transaction metier
  -> ecrit donnees
  -> ecrit event outbox
worker
  -> publie event
  -> marque event publie
```

Avantages :

- pas d'event perdu si le process crash ;
- retry propre ;
- integration future avec queues ;
- projection read models.

### Read models

Pour les vues frequentes :

- balance par owner ;
- entitlements actifs ;
- subscriptions actives ;
- coupon stats ;
- ledger timeline.

On peut ajouter des projections optimisees plutot que multiplier les jointures.

### Cache

Cache possible pour :

- currencies ;
- products ;
- plans ;
- policy definitions ;
- public catalog.

Le cache ne doit pas cacher les mutations critiques de ledger.

### Query instrumentation

Les repositories devraient pouvoir etre enveloppes :

```ts
instrumentRepositories(repositories, observability)
```

Cela permet de mesurer :

- duree ;
- erreurs ;
- nombre d'appels ;
- requetes lentes.

Sans polluer chaque repository avec du code de monitoring.

### Workers

Ajouter une primitive worker :

- outbox dispatcher ;
- subscription expiration ;
- cleanup flows expires ;
- cleanup rate limit buckets ;
- diagnostics snapshots.

Les workers doivent etre optionnels et pilotables par le developpeur.

## Priorites recommandees

### P0 - Solidifier le coeur Business

1. SubjectReference.
2. PlanGroup simple via `groupKey`.
3. Amount helpers et validation stricte.
4. Transactions metier / unit of work.
5. Idempotency keys.
6. Clarification `CouponEffect`.

### P1 - Production readiness

1. Event outbox.
2. Observability contracts.
3. Health checks.
4. Metrics essentielles.
5. Repository contract tests.
6. Garde-fous Inventory minimal.

### P2 - Extension produit

1. Policies standards.
2. Subscription lifecycle complet.
3. Admin services/routes dans module separe.
4. Read models.
5. SDK client plus riche.

### P3 - Ecosystem

1. PostgreSQL adapter.
2. Redis rate limit / cache adapters.
3. OpenTelemetry adapter.
4. Prometheus adapter.
5. Payment adapters.
