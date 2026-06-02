# Policy And ACL Boundary

## Objectif

Clarifier la difference entre policies simples et ACL ABAC avance.

Les deux doivent etre composables dans l'action pipeline.

## foundry-policy

`foundry-policy` fournit :

- policy registry ;
- policy sets ;
- decisions allow/deny/challenge ;
- validation de config ;
- policies standards simples.

Exemples :

- `subject.has-entitlement` ;
- `plan.only-one-active-per-group` ;
- `rate-limit.within-limit` ;
- `oauth2.connection.allowed-for-login`.

## foundry-acl

`foundry-acl` fournit le moteur ABAC avance.

Il est separe car :

- son modele sera plus riche ;
- il aura sa propre specification ;
- il ne doit pas alourdir les modules simples.

## Action pipeline

Ordre recommande :

```txt
policy engine
then
acl engine
```

Ou configuration explicite si une action veut l'inverse.

## Policy context

```ts
interface PolicyContext {
  action: string;
  subject?: SubjectReference;
  actor?: SubjectReference;
  target?: ActionTarget;
  repositories: RepositoryRegistry;
  now: Date;
  metadata?: Record<string, unknown>;
}
```

## Decisions

```ts
type Decision =
  | { allowed: true }
  | { allowed: false; reason: string; publicMessage?: string }
  | { challenge: true; type: string; metadata?: Record<string, unknown> };
```

## Module policies

Un module peut fournir des policies standards.

Le moteur reste global.

Business ne doit pas posseder son propre moteur.

Auth ne doit pas posseder son propre moteur.

## Route policies

Les routes metier peuvent utiliser :

```ts
requirePolicy({
  action: "reports.read",
  policies: { refs: [...] }
})
```

Mais la securite principale doit vivre au niveau action pipeline.

## Migration depuis l'etat actuel

Aujourd'hui :

- Business possede `BusinessPolicyRegistry` ;
- Core possede des security checks ;
- routes peuvent ajouter un middleware Business policy.

Cible :

- extraire `BusinessPolicyRegistry` vers `foundry-policy` ;
- convertir les checks Core en checks action pipeline ;
- brancher plus tard `foundry-acl` comme etape dediee.
