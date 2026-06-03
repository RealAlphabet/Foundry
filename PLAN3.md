# PLAN3 - Governance, Admin Et Privacy

## Objectif

Definir un socle declaratif de gouvernance des ressources pour que `foundry-admin`, et plus tard `foundry-privacy`, puissent exploiter les donnees des modules sans devenir fortement couples aux modules et sans forcer chaque module a maintenir une API admin specifique.

Principe :

```txt
les modules declarent
le runtime enregistre
admin/privacy exploitent
```

Les modules ne doivent pas exposer de routes admin. Ils declarent la gouvernance de leurs ressources : champs, droits de mutation, relations subject, transitions, retention, privacy, metrics et read models.

## Priorite 1 - Refactor OAuth2 Vers SubjectReference

OAuth2 doit remplacer `userId` par `subject` la ou une connexion externe est liee a un acteur.

Etat cible :

```ts
OAuthConnection {
  id: string;
  subject: SubjectReference;
  providerKey: string;
  providerType: string;
  providerUserId: string;
  loginEnabled: boolean;
  scopes: string[];
  createdAt: string;
}
```

Regles :

- `providerKey + providerUserId` reste unique.
- Une connexion externe appartient a un `SubjectReference`, pas forcement a un user technique.
- Les routes Identity continuent a deriver `{ type: "user", id: req.user.id }`.
- Les policies OAuth2 utilisent `subject`.
- Les repositories stockent `subject_type`, `subject_id`.
- Les anciens noms `listByUserId`, `enableLogin(userId, ...)`, `disconnect(userId, ...)` deviennent des APIs subject-based.

Tests attendus :

- connecter un compte OAuth2 a `{ type: "user", id }` ;
- refuser le meme compte provider pour un autre subject sur le meme `providerKey` ;
- autoriser le meme `providerUserId` sur deux `providerKey` differents ;
- verifier que les routes HTTP continuent a fonctionner pour un user authentifie ;
- verifier qu'aucun type OAuth2 public n'expose `userId` sauf contexte Auth strictement necessaire.

## Priorite 2 - Creer Le Contrat Governance

Creer un package ou contrat transverse, provisoirement :

```txt
packages/foundry-governance
```

ou, si on veut limiter les packages au debut, un contrat exporte par Core sans logique metier.

Contrats cibles :

```ts
GovernanceResourceDescriptor
GovernanceFieldDescriptor
GovernanceMutationDescriptor
GovernanceTransitionDescriptor
GovernancePrivacyDescriptor
GovernanceMetricDescriptor
GovernanceReadModelDescriptor
```

Le contrat doit permettre a un module de declarer :

- les ressources connues ;
- leur source data ;
- les champs lisibles ;
- les champs modifiables ;
- les champs PII ;
- les references subject ;
- les mutations directes autorisees ;
- les transitions metier disponibles ;
- les read models exposables ;
- les metrics exposables ;
- les comportements export/anonymize/delete/retain.

## Priorite 3 - Data-Informed, Pas Data-Only

`foundry-data` fournit l'inventaire technique.

Un module fournit la gouvernance.

Admin ne doit jamais deduire automatiquement qu'une entite est librement editable parce qu'elle existe dans `foundry-data`.

Cas simples :

```ts
mutation: {
  type: "data.patch",
  allowedFields: ["displayName", "metadata"]
}
```

Cas sensibles :

```ts
mutation: {
  type: "runtime.action",
  action: "business.subscription.cancel_at_period_end"
}
```

Regle :

- CRUD declaratif uniquement pour les champs explicitement autorises.
- Action runtime obligatoire pour toute mutation avec invariant metier fort.
- Ledger, sessions, provider identities, subscriptions et gift cards ne doivent pas etre mutables en data patch libre.

## Priorite 4 - Declarer Les Ressources Par Module

Chaque module declare ses descriptors dans son manifeste ou dans une extension runtime :

```ts
extensions: {
  governance: {
    resources: [...]
  }
}
```

Ressources initiales a declarer :

- Auth : `auth.user`, `auth.session`, `auth.passkey`, `auth.totp_secret`, `auth.backup_code`.
- OAuth2 : `oauth2.connection`, `oauth2.authorization_flow`.
- Business : currencies, wallets, ledger transactions, inventory, entitlements, products, plans, subscriptions, coupons, gift cards, purchases, quotes.
- Storage : buckets, objects, upload sessions.

Les descriptors doivent separer :

- affichage admin ;
- mutation autorisee ;
- privacy/RGPD ;
- transitions ;
- metrics/read models.

## Priorite 5 - Privacy Et Subject Dependencies

Chaque ressource contenant un `SubjectReference` doit declarer son comportement privacy.

Exemple :

```ts
privacy: {
  subjectRefs: [
    {
      field: "subject",
      onExport: "include",
      onAnonymize: "replace_with_tombstone",
      onDelete: "retain"
    }
  ],
  piiFields: ["email", "displayName"],
  retention: {
    reason: "accounting_integrity",
    minimumDays: 3650
  }
}
```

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

Objectifs :

- export RGPD multi-modules ;
- anonymisation multi-modules ;
- suppression controlee ;
- rapport de dependances subject ;
- justification de retention ;
- blocage explicite quand suppression impossible.

## Priorite 6 - Foundry Admin Consommera Governance

`foundry-admin` ne doit pas dependre fortement des modules.

Il consommera :

- governance resource descriptors ;
- action pipeline ;
- policy/ACL ;
- data runtime ;
- observability ;
- events/outbox.

Admin generera plus tard :

- routes admin ;
- formulaires ;
- listes ;
- detail pages ;
- transitions ;
- dashboards ;
- exports ;
- operations auditables.

Aucune route admin ne doit etre codee dans Auth, OAuth2, Business ou Storage.

## Priorite 7 - Tests Architecture

Ajouter des tests qui interdisent :

- `userId` public dans OAuth2 connection hors Auth compatibility temporaire ;
- routes admin dans les modules ;
- mutation admin non declaree ;
- descriptor governance sans privacy pour une ressource contenant `SubjectReference` ;
- descriptor `data.patch` sur un champ non autorise ;
- transition qui ne passe ni par `data.patch` explicite, ni par `runtime.action`.

## Decisions Verrouillees

- Admin est un consommateur de descriptors, pas le proprietaire des ressources.
- Les modules declarent la gouvernance, pas des routes admin.
- Data expose la structure, pas les droits metier.
- Les transitions metier vivent dans les descriptors de gouvernance du module proprietaire.
- OAuth2 doit passer en `SubjectReference` avant de stabiliser les descriptors Admin/Privacy.

## Etat D'Implementation

- `foundry-oauth2` utilise maintenant `SubjectReference` pour les connexions externes persistantes.
- Les routes Identity continuent a deriver `{ type: "user", id: req.user.id }`.
- `foundry-governance` existe comme package transverse dedie.
- `createFoundryKernel` expose `runtime.governance`.
- `FoundryModuleRegistry` enregistre les descriptors Governance avant `module.register(runtime)`.
- Auth, OAuth2, Business et Storage declarent leurs premieres ressources Governance.
- Les ressources comptables Business restent readonly ; les subscriptions exposent des transitions runtime action.
- Storage ne declare aucune route admin ; les futures routes admin devront consommer Governance.
