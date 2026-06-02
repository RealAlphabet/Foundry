# Foundry Platform Overview

## Objectif

Foundry doit devenir une plateforme modulaire.

Le kernel ne doit pas etre une application d'identite enrichie au fil du temps.

Il doit fournir le runtime commun sur lequel des modules independants peuvent s'enregistrer :

- auth ;
- oauth2 ;
- business ;
- storage ;
- policy ;
- acl ;
- observability ;
- admin.

## Packages cibles

```txt
foundry-kernel
foundry-data
foundry-policy
foundry-acl
foundry-observability
foundry-auth
foundry-oauth2
foundry-business
foundry-storage
foundry-admin
```

## Responsabilites

### foundry-kernel

Responsable de :

- runtime ;
- module registration ;
- dependency registry ;
- action pipeline ;
- route mounting ;
- lifecycle ;
- erreurs communes ;
- config partagee.

Le kernel ne connait pas :

- users ;
- sessions ;
- OAuth ;
- wallets ;
- storage ;
- ACL metier.

### foundry-data

Responsable de :

- declarations d'entites ;
- schema ;
- migrations ;
- transactions ;
- repositories generes ou semi-generes ;
- pagination ;
- adapters SQLite, PostgreSQL, MongoDB ou custom ;
- contract tests.

### foundry-policy

Responsable de :

- policies simples et composables ;
- evaluation d'un `PolicySet` ;
- decisions `allow` / `deny` / eventuellement `challenge` selon action pipeline ;
- policies standards non ABAC.

### foundry-acl

Responsable du moteur ABAC avance.

Ce package sera separe.

La specification ABAC complete n'est pas definie dans cette passe.

### foundry-observability

Responsable des contrats :

- logger ;
- metrics ;
- tracer ;
- health ;
- diagnostics.

Les providers concrets restent optionnels.

### foundry-auth

Responsable de :

- users ;
- sessions ;
- credentials password ;
- TOTP ;
- passkeys ;
- backup codes ;
- auth flows.

### foundry-oauth2

Responsable de :

- providers OAuth2 ;
- OAuth connections ;
- linking ;
- login via OAuth ;
- refresh tokens ;
- policies de link/login/usage.

### foundry-business

Responsable de :

- currencies ;
- wallets ;
- ledger ;
- inventory ;
- entitlements ;
- products ;
- plans ;
- subscriptions ;
- purchases ;
- coupons ;
- gift cards.

### foundry-storage

Responsable de :

- buckets ;
- objects ;
- upload sessions ;
- download tokens ;
- metadata ;
- provider adapters S3, MinIO ou custom.

### foundry-admin

Responsable de :

- routes admin ;
- UI admin ;
- operations humaines ;
- dashboards ;
- diagnostics ;
- replays ;
- corrections.

Admin consomme les modules.

Admin ne doit pas etre une dependance des modules.

## Regles de dependances

Autorise :

```txt
business -> kernel, data, policy, observability
auth     -> kernel, data, policy, observability
oauth2   -> kernel, data, policy, observability, auth optional
storage  -> kernel, data, policy, observability
admin    -> tous les modules qu'il administre
```

Interdit :

```txt
kernel -> auth
kernel -> business
kernel -> storage
auth -> business
business -> admin
business -> storage
storage -> business
```

## Principe central

Tout module declare :

- ses entites data ;
- ses actions ;
- ses routes optionnelles ;
- ses policies standards ;
- ses diagnostics ;
- ses clients SDK eventuels.

Le kernel orchestre.

Le module execute sa logique metier.

Le data layer persiste.

La policy/ACL decide.

L'observability observe.

## Migration depuis l'etat actuel

Aujourd'hui :

- `foundation-core` contient auth, OAuth, repositories SQLite et runtime ;
- `foundry-business` contient son propre moteur de policies et ses repositories SQLite ;
- observability est dans Core ;
- les routes Business protegent seulement certains cas via code local.

Cible :

- extraire progressivement auth, oauth2, policy, data et observability ;
- garder des facades compatibles temporairement ;
- deplacer les repositories vers `foundry-data` au fil des modules ;
- faire passer les actions critiques par l'action pipeline.
