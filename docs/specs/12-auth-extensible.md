# Auth Extensible

## Objectif

`foundry-auth` doit pouvoir remplacer ou ajouter des methodes d'authentification sans modifier le kernel.

Core ne connait pas :

- users ;
- credentials ;
- sessions ;
- OAuth2 ;
- passkeys ;
- TOTP ;
- backup codes.

Auth possede les primitives d'authentification. OAuth2, passkeys et username/password sont des implementations ou extensions de ces primitives.

## Responsabilites

`foundry-auth` possede :

- credentials ;
- auth methods ;
- auth flows ;
- challenges ;
- sessions ;
- session issuance ;
- policies de linking de comptes.

`foundry-oauth2` possede :

- providers OAuth2 ;
- echange code/token ;
- stockage chiffre des connexions externes ;
- refresh/revocation provider ;
- actions de link/login OAuth2.

`foundry-oauth2` peut demander a `foundry-auth` de creer une session apres validation explicite des policies. Il ne cree pas de session directement.

## Interfaces Cibles

```ts
interface AuthMethodProvider {
  name: string;
  start(input: AuthMethodStartInput): Promise<AuthMethodStartResult>;
  complete(input: AuthMethodCompleteInput): Promise<AuthMethodCompleteResult>;
}

interface AuthFlowHandler {
  action: string;
  start(input: AuthFlowStartInput): Promise<AuthFlowResult>;
  complete(input: AuthFlowCompleteInput): Promise<AuthFlowResult>;
}

interface CredentialVerifier {
  type: string;
  verify(input: CredentialVerifyInput): Promise<CredentialVerifyResult>;
}

interface SessionIssuer {
  issue(input: SessionIssueInput): Promise<SessionIssueResult>;
  revoke(input: SessionRevokeInput): Promise<void>;
}

interface AccountLinkingPolicy {
  evaluate(input: AccountLinkingPolicyInput): Promise<AccountLinkingPolicyDecision>;
}
```

Ces interfaces sont une cible de conception. Elles ne sont pas encore l'API publique stable.

## Actions

Les actions specialisees restent explicites :

```txt
auth.login.password
auth.login.passkey
oauth2.login.start
oauth2.login.complete
auth.session.create
auth.session.revoke
```

Chaque action passe par `runtime.actions.run(...)` pour conserver policies, ACL, rate limit, captcha, hooks, observability et transactions.

## Regles De Conception

- Username/password est une methode Auth remplaçable.
- Passkey peut etre un login complet ou un challenge selon le flow.
- OAuth2 est une extension de login/linking, pas une dependance Core.
- Un flow multi-etapes doit etre represente par Auth, pas par les routes.
- Une session ne peut etre emise que par Auth.
- Une policy decide si une connexion OAuth2 peut authentifier ou seulement etre liee.

## Hors Perimetre Actuel

Ce document ne demande pas encore :

- de remplacer `AuthenticationService` ;
- de migrer toutes les routes vers un moteur `AuthMethodProvider` ;
- de changer le format public des responses Auth ;
- d'implementer OAuth2 login complet.
