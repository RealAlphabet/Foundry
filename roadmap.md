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

## Prochaines etapes recommandees

### 1. SQLiteAuthFlowManager

Le flow manager actuel est en memoire.

C'est suffisant pour :

- developpement ;
- tests ;
- exemple local.

Mais pas pour :

- production ;
- plusieurs instances serveur ;
- redemarrage de process ;
- audit minimal.

Il faut ajouter :

```txt
src/infrastructure/sqlite/sqlite-auth-flow-manager.ts
```

avec une table :

```txt
auth_flows
```

### 2. ChallengeVerifier registry

Introduire :

```ts
ChallengeVerifierRegistry
```

pour que `completeChallenge` reste generique mais delegue proprement selon le type.

### 3. Flow concurrency check

La concurrence de flows doit rester un check composable, pas une configuration rigide.

```ts
const loginFlowConcurrency = new FlowConcurrencyCheck({
  flowManager,
  maxActive: 5,
  onOverflow: "cancel_oldest"
});
```

Puis :

```ts
"auth.login.password": [
  globalAuthLimit,
  accountLoginLimit,
  loginFlowConcurrency,
  captchaCheck
]
```

Ainsi le developpeur peut partager librement les memes limites et checks entre plusieurs flows.

### 4. RateLimitStore persistant

Ajouter :

- `SQLiteRateLimitStore` pour MVP ;
- `RedisRateLimitStore` plus tard.

### 5. Backup codes

Regles :

- disponibles seulement si TOTP actif ;
- visibles une seule fois ;
- stockes hashes ;
- consommables une seule fois ;
- regeneration invalide les anciens ;
- regeneration exige challenge fort recent.

### 6. Passkeys

Regles :

- TOTP actif requis pour ajouter une passkey ;
- challenge TOTP recent requis ;
- passkey suffisante comme login complet ;
- listing / rename / delete des passkeys ;
- TOTP non desactivable tant que passkeys ou backup codes actifs existent.

### 7. Tests de securite

Ajouter des tests pour :

- captcha non complete ;
- flow expire ;
- flow consomme ;
- flow avec mauvais email ;
- flow avec mauvaise action ;
- trop de tentatives de completion ;
- ancien flow remplace / reutilise ;
- rate limit creation flow ;
- password policy refusee.

## Priorite proposee

1. SQLiteAuthFlowManager
2. ChallengeVerifierRegistry
3. Flow concurrency policy
4. SQLiteRateLimitStore
5. Backup codes
6. Passkeys
7. Zxcvbn optionnel
