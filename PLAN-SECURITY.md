# PLAN - Foundry Security Transverse

## Objectif

Extraire les primitives de securite interactives hors de `foundry-auth`.

Auth doit consommer ces primitives, pas les posseder.

Le but est de garder deux niveaux :

- bas niveau flexible : checks, challenges, flows, rate limit, captcha ;
- haut niveau DX : presets Auth/OAuth2/Storage/Business.

## Probleme Actuel

Le stockage des flows supporte deja plusieurs challenges :

```ts
flow.challenges: SecurityChallenge[]
```

Mais les decisions runtime ne transportent qu'un seul challenge :

```ts
{ effect: "challenge", challenge }
```

Donc l'implementation force un modele "un challenge a la fois", meme si le stockage sait faire plus.

Autre probleme : rate limit, captcha, flow concurrency et verifiers generiques vivent dans `foundry-auth`, alors qu'ils sont utiles pour OAuth2, Business, Storage, Admin, webhooks et API publiques.

## Decisions

- Creer `packages/foundry-security`.
- Garder `foundry-auth/src/security` comme facade de compatibilite.
- Supporter `challenge` unique et `challenges` multiples dans les decisions.
- Garder `deny` prioritaire sur `challenge`.
- Ajouter un mode de collecte des challenges :
  - `first_required`
  - `collect_challenges`
- Ne pas deplacer les verifiers TOTP, backup codes et passkey hors Auth : ils restent specialises Auth.
- Deplacer/generaliser :
  - `RateLimitStore`
  - `RateLimitCheck`
  - `CaptchaProvider`
  - `CaptchaCheck`
  - `SecurityChallenge`
  - `ChallengeVerifier`
  - `ChallengeVerifierRegistry`
  - `CaptchaChallengeVerifier`
  - `SecurityService`
  - `SecurityPolicyRegistry`
  - `AuthFlowManager` renomme conceptuellement `SecurityFlowManager`
  - `MemoryAuthFlowManager` garde un alias de compatibilite.

## Architecture Cible

```txt
foundry-security
  primitives bas niveau
  flow/challenge/rate-limit/captcha
  presets generiques

foundry-auth
  users
  sessions
  credentials
  totp/passkey/backup code services
  auth method providers
  verifiers specialises Auth
  presets Auth construits avec foundry-security
```

## Etapes

1. Fait - creer le package `foundry-security`.
2. Fait - y exposer les primitives de flow/challenge/rate-limit/captcha.
3. Fait - adapter `ActionDecision`, `PolicyDecision` et `SecurityDecision` aux challenges multiples.
4. Fait - adapter `ActionPipeline`, `PolicyRegistry`, `SecurityService`, `FlowCoordinator`.
5. Fait - faire de `foundry-auth/src/security` une facade de compatibilite.
6. Fait - garder les verifiers Auth specialises dans Auth.
7. Fait - ajouter tests multi-challenges.
8. Fait - mettre a jour docs et exports.

## Regles De Simplicite

- Pas de nouveau moteur policy.
- Pas de nouveau moteur ACL.
- Pas de changement de routes.
- Pas de breaking change public inutile : les anciennes formes `challenge` restent acceptees.
- Le haut niveau DX sera construit au-dessus des primitives, pas melange dans les primitives.
