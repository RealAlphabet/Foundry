# Auth Module

## Objectif

Extraire l'auth hors du kernel.

`foundry-auth` devient responsable de l'identite applicative.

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

Actions recommandees :

```txt
auth.user.create
auth.login.password
auth.login.passkey
auth.session.revoke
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
/auth/logout
/auth/challenges/:flowId/complete
/security/totp
/security/passkeys
/security/backup-codes
```

Le developpeur peut les desactiver.

## Relation avec OAuth2

Auth peut consommer OAuth2 pour login.

OAuth2 reste un module separe.

Auth decide de creer une session apres validation des policies OAuth2 login.

## Migration depuis l'etat actuel

Aujourd'hui auth est dans Core.

Cible :

- `createAuthModule` ;
- data declarations auth ;
- actions auth ;
- routes auth optionnelles ;
- SDK auth separe ou facade compatible temporaire.
