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
- OAuth2 ;
- TOTP ;
- passkeys ;
- backup codes ;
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
- credentials ;
- password policies ;
- TOTP ;
- passkeys ;
- backup codes ;
- auth flows.

### foundry-oauth2

Responsable de :

- providers OAuth2 ;
- OAuth connections ;
- linking ;
- login via OAuth2 ;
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
storage  -> kernel, data, policy, acl, observability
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
data/policy/acl/observability -> auth, oauth2, business, storage, admin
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

## Etat Actuel

- `foundation-core` est le kernel pur.
- `foundry-auth` contient les sources canoniques Auth.
- `foundry-oauth2` contient les sources canoniques OAuth2.
- `foundry-identity` compose Auth + OAuth2 pour les projets qui veulent un preset.
- Business et Storage passent leurs actions sensibles par l'action pipeline.
- Les tests d'architecture protegent les frontieres de dependances.
