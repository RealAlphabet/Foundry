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
8. ACL engine if configured
9. transaction boundary if action requires it
10. handler
11. outbox/events
12. after hooks
13. metrics/traces/logs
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

## Transactions

Une action peut declarer :

```ts
transaction: "required" | "optional" | "none"
```

Si `required`, le data layer doit fournir une vraie garantie transactionnelle.

Si l'adapter data ne le permet pas, l'action doit echouer au demarrage ou a l'appel avec une erreur claire.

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

Business a des services et routes.

Prochaine etape :

- declarer les actions Business ;
- faire passer les routes Business par `runtime.actions.run` ;
- deplacer les rate limits/policies route dans la configuration action ;
- conserver les services pour les appels internes mais documenter les chemins proteges.
