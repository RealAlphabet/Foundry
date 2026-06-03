# Action Pipeline

## Objectif

Centraliser l'execution des actions sensibles.

Une route, un worker, un webhook ou un appel service doivent pouvoir passer par le meme pipeline.

Cela evite de proteger seulement les routes et de laisser les services contournables.

## Interface cible

```ts
runtime.actions.run("business.product.purchase", context, async () => {
  return business.services.products.purchase(input);
});
```

## Etat implementation

Le pipeline Core existe dans :

```txt
src/core/actions
```

Exports principaux :

```ts
ActionPipeline
ActionPipelineError
ActionRunner
ActionDefinition
ActionCheck
ActionHooks
ActionAclMode
```

`createFoundryKernel(...)` expose :

```ts
foundry.actions.run(...)
```

et les modules recoivent :

```ts
runtime.actions
```

Auth passe deja par le pipeline pour :

```txt
auth.register
auth.login.password
auth.session.revoke
auth.flow.complete:<type>
```

`SecurityService` reste responsable des flows et des verifiers de challenges. L'action pipeline orchestre l'action nommee, les hooks, les checks, la transaction, l'observabilite et la consommation du flow apres succes.

Le pipeline peut aussi recevoir :

```ts
new ActionPipeline({
  policies,
  acl: {
    engine,
    resources
  }
});
```

## Action context

```ts
interface ActionContext {
  action: string;
  subject?: SubjectReference;
  actor?: SubjectReference;
  target?: ActionTarget;
  request?: HttpRequestContext;
  metadata?: Record<string, unknown>;
}
```

## Pipeline

Ordre recommande :

```txt
1. normalize context
2. validate input
3. before hooks
4. security checks
5. rate limits
6. captcha/challenge if configured
7. policy engine
8. ACL engine if configured and action enables it
9. action checks
10. transaction boundary if action requires it
11. handler
12. outbox/events
13. after hooks
14. metrics/traces/logs
```

## Checks

Un check peut retourner :

```ts
allow
deny
challenge
```

Exemples :

- rate limit ;
- captcha adaptatif ;
- compte suspendu ;
- TOTP requis ;
- entitlement requis ;
- ACL ABAC.

`ActionCheck` reste le niveau bas. Les policies generiques et l'ACL ont maintenant des etapes dediees.

## ACL

Une action active l'ACL explicitement :

```ts
runtime.actions.register({
  name: "storage.object.delete",
  acl: "required"
});
```

Modes :

```ts
acl: "required" | "optional" | "none"
```

Le pipeline construit :

- un subject depuis `userId` ou `actorId` ;
- une resource depuis `target` ;
- une ressource enrichie via `AclResourceLoaderRegistry` si configure.

Si `acl: "required"` est configure sans engine, l'action echoue avec :

```txt
action_acl_engine_required
```

Si le subject, la target ou la resource manquent, l'action est bloquee avant le handler.

## Transactions

Une action peut declarer :

```ts
transaction: "required" | "optional" | "none"
```

Si `required`, le data layer doit fournir une vraie garantie transactionnelle.

Si l'adapter data ne le permet pas, l'action doit echouer au demarrage ou a l'appel avec une erreur claire.

Le pipeline supporte deux niveaux de transaction manager :

```ts
new ActionPipeline({
  transactionManager: coreTransactionManager
});

runtime.actions.register({
  name: "storage.object.delete",
  transaction: "required",
  transactionManager: storageTransactionManager
});
```

Resolution :

```txt
1. transactionManager passe a run(...)
2. transactionManager de l'action enregistree
3. transactionManager global du pipeline
4. si transaction = required -> erreur action_transaction_required
5. si transaction = optional -> execution sans transaction
```

`createFoundryKernel(...)` branche un transaction manager global quand `data.store` ou `data.runtime` est fourni.

Les modules qui possedent leur propre data store doivent declarer leur transaction manager par action.

## Routes et services

Une route ne doit pas appeler directement une mutation critique non protegee.

Recommande :

```ts
router.post("/products/:id/purchase", auth, async (req, res) => {
  const result = await runtime.actions.run("business.product.purchase", ctx, () =>
    business.products.purchase(...)
  );
  res.json(result);
});
```

Le service peut aussi exposer une API interne, mais les modules officiels doivent utiliser l'action pipeline.

## Hooks

Hooks possibles :

- `beforeAction`;
- `afterAction`;
- `onDenied`;
- `onChallenge`;
- `onError`;
- `onCommitted`.

Les hooks ne doivent pas modifier silencieusement l'input critique sans trace.

## Observability

Chaque action doit produire :

- span ;
- duration ;
- result status ;
- error code ;
- optional action metrics.

Pas de secrets dans les logs ou metrics.

## Migration depuis l'etat actuel

Auth utilise maintenant l'action pipeline.

Business a encore des services et routes.

Prochaine etape :

- declarer les actions Business ;
- faire passer les routes Business par `runtime.actions.run` ;
- deplacer les rate limits/policies route dans la configuration action ;
- conserver les services pour les appels internes mais documenter les chemins proteges.
