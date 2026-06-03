# foundry-governance

`foundry-governance` est un package transverse. Il ne connait aucun module metier.

Il fournit les descriptors que `foundry-admin` et `foundry-privacy` consommeront plus tard pour comprendre les ressources exposees par les modules.

## Principe

```txt
foundry-data decrit la structure technique
le module decrit la gouvernance
admin/privacy consomment les descriptors
```

Une entite presente dans `foundry-data` n'est jamais editable par defaut. Le module doit declarer explicitement les mutations autorisees.

## Ressource

```ts
const descriptor = {
  key: "business.subscription",
  module: "foundry-business",
  source: { type: "data.entity", entity: businessSubscriptionEntity },
  fields: {
    subject: { read: true, subjectRef: true },
    status: { read: true, update: false }
  },
  mutations: [{ type: "readonly" }],
  transitions: [
    {
      key: "cancel_at_period_end",
      mutation: {
        type: "runtime.action",
        action: "business.subscription.cancel_at_period_end"
      }
    }
  ],
  privacy: {
    subjectRefs: [
      {
        field: "subject",
        onExport: "include",
        onAnonymize: "replace_with_tombstone",
        onDelete: "cancel_then_retain"
      }
    ]
  }
};
```

## Mutations

- `readonly` : ressource consultable mais non modifiable directement.
- `data.patch` : patch direct limite a `allowedFields`.
- `runtime.action` : mutation deleguee a `ActionPipeline`, pour conserver policies, ACL, checks, hooks et invariants metier.

Les transitions doivent toujours declarer une mutation explicite.

## Privacy

Tout champ marque `subjectRef: true` doit avoir une declaration `privacy.subjectRefs`.

Comportements supportes :

- `include`
- `exclude`
- `delete`
- `retain`
- `anonymize`
- `replace_with_tombstone`
- `cancel_then_retain`
- `delete_or_reassign`
- `manual_review_required`

Ces descriptors permettront ensuite les exports RGPD, l'anonymisation, les rapports de dependances subject et les suppressions controlees.

## Metrics et read models

Governance peut declarer des metrics et des read models consommables plus tard par `foundry-admin`.

Le package reste declaratif : il ne lance pas de query, n'appelle pas de repository et n'execute pas d'action.

Exemple :

```ts
{
  key: "business.subscription",
  module: "foundry-business",
  readModels: [
    {
      key: "business.subscriptions.active",
      description: "Active subscriptions by subject.",
      source: {
        type: "repository.read_model",
        name: "business.read_models.activeSubscriptions"
      },
      parameters: [
        { name: "subject", type: "subject" },
        { name: "groupKey", type: "string" }
      ],
      pagination: {
        type: "cursor",
        defaultLimit: 50,
        maxLimit: 500
      },
      result: { type: "list" }
    }
  ],
  metrics: [
    {
      key: "business.ledger.transactions.recent",
      source: {
        type: "repository.read_model",
        name: "business.diagnostics.ledgerTransactionsRecent"
      },
      parameters: [{ name: "limit", type: "number" }],
      result: { type: "list" }
    }
  ]
}
```

Sources supportees :

- `repository.read_model`
- `runtime.action`
- `observability.diagnostics`
- `observability.metric`
- `virtual`

Validation runtime :

- key obligatoire ;
- source obligatoire ;
- noms de parametres uniques ;
- `enum` doit declarer `enumValues` ;
- pagination positive et coherente.

Admin pourra utiliser ces descriptors pour afficher des listes, compteurs ou diagnostics sans hardcoder les modules. Le module garde la responsabilite de declarer ce qui est visible, patchable, transitionnable, exportable ou supprimable.
