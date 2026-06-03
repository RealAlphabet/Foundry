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

Ordre effectif :

```txt
1. security checks / challenges
2. generic policies
3. ACL if the action enables it
4. action checks
5. transaction
6. handler
```

Une action sensible doit declarer ses protections dans l'action definition quand c'est possible.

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

## Quand utiliser quoi

Utiliser une policy quand la question est une regle simple et composable :

- rate limit ;
- captcha adaptatif ;
- plan actif requis ;
- entitlement requis ;
- periode de validite ;
- quota metier.

Utiliser ACL quand la question depend d'une ressource chargee et d'une relation sujet/ressource :

- owner only ;
- bucket public/private ;
- membre d'organisation ;
- role dans un projet ;
- ABAC avance.

Utiliser un `ActionCheck` bas niveau pour les checks transversaux qui ne sont pas naturellement une policy declarative.

## Exemple serveur

```ts
runtime.actions.register({
  name: "storage.object.delete",
  acl: "required",
  policies: {
    refs: [{ name: "rate-limit.within-limit", config: { key: "storage.delete" } }]
  }
});

await runtime.actions.run(
  "storage.object.delete",
  {
    subject: { type: "user", id: user.id },
    target: { type: "storage.object", id: objectId }
  },
  () => storage.objects.delete(objectId)
);
```

## Migration depuis l'etat actuel

Aujourd'hui :

- Business possede `BusinessPolicyRegistry` ;
- Core possede des security checks ;
- routes peuvent ajouter un middleware Business policy.

Cible :

- extraire `BusinessPolicyRegistry` vers `foundry-policy` ;
- convertir les checks Core en checks action pipeline ;
- brancher plus tard `foundry-acl` comme etape dediee.
