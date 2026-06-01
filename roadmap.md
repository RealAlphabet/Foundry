# Roadmap Foundation Core

Ce document garde une trace des choix d'architecture et des prochaines etapes.

## Etat actuel

Foundation Core dispose maintenant de :

- une architecture separee domaine / services / repositories / infrastructure / API ;
- un MVP SQLite isole dans `src/infrastructure/sqlite` ;
- un SDK client `@foundation/client` ;
- un moteur de security policies par action ;
- des `SecurityCheck` composables ;
- un rate limit token bucket ;
- un provider Cloudflare Turnstile ;
- un systeme de flows court terme via `AuthFlowManager` ;
- une policy de mot de passe injectable ;
- une policy de mot de passe simple fournie par defaut ;
- un exemple Turnstile dans `examples/turnstile-express`.

Le code metier ne depend pas directement de SQLite.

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
