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
