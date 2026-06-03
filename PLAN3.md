# PLAN3 - Suite Foundry : Admin, Privacy Et Gouvernance

## Objectif

Ce fichier devient le plan restant consolide.

Les chantiers deja termines ont ete retires :

- Core est redevenu un kernel pur.
- Les routes admin hardcodees des modules ont ete supprimees.
- Les actions sensibles passent par `ActionPipeline`.
- OAuth2 utilise `SubjectReference` pour les connexions externes.
- `foundry-governance` existe et est expose via `runtime.governance`.
- Auth, OAuth2, Business et Storage declarent leurs premiers descriptors Governance.

Le prochain objectif est de construire les consommateurs de ces descriptors, sans recoupler les modules entre eux.

## Principes Verrouilles

- Admin est un consommateur de descriptors, pas le proprietaire des ressources.
- Les modules declarent la gouvernance, pas des routes admin.
- `foundry-data` expose la structure technique, pas les droits metier.
- `foundry-governance` expose les droits de lecture, mutation, transitions, privacy, metrics et read models.
- Les transitions metier vivent dans les descriptors du module proprietaire.
- Toute mutation sensible doit passer par `runtime.actions`.
- Core ne doit pas connaitre Auth, OAuth2, Business, Storage, Identity, Admin ou Privacy.
- Les modules metier ne doivent pas coder de routes admin.

## Priorite 1 - Foundry Admin

Creer plus tard :

```txt
packages/foundry-admin
```

Admin devra consommer :

- `runtime.governance`;
- `runtime.data`;
- `runtime.actions`;
- `foundry-policy`;
- `foundry-acl`;
- `runtime.observability`;
- events/outbox.

Admin ne doit pas dependre fortement des modules metier.

Il devra generer ou exposer de maniere generique :

- listes de ressources;
- details de ressources;
- mutations `data.patch` limitees aux champs declares;
- transitions `runtime.action`;
- read models;
- metrics;
- exports;
- operations auditables.

### Regles Admin

- Une entite `foundry-data` n'est jamais editable par defaut.
- Une ressource sans descriptor Governance n'est pas administrable.
- Une mutation `data.patch` ne peut toucher que `allowedFields`.
- Une transition doit passer par `runtime.action` ou une mutation explicite.
- Les policies, ACL, checks et hooks doivent etre appliques via `ActionPipeline`.
- Les routes Admin seront dans `foundry-admin`, jamais dans Auth, OAuth2, Business ou Storage.

### Questions A Stabiliser Avant Implementation

- Format exact des routes Admin generiques.
- Comment passer le subject admin et le contexte d'audit.
- Comment exposer les schemas de formulaire sans supposer une UI precise.
- Comment paginer les ressources de facon uniforme via `foundry-data`.
- Comment afficher les transitions disponibles selon l'etat courant et les policies.

## Priorite 2 - Foundry Privacy / RGPD

Creer plus tard :

```txt
packages/foundry-privacy
```

Privacy devra exploiter les descriptors `privacy` pour produire :

- export des donnees d'un subject;
- rapport de dependances multi-modules;
- anonymisation;
- suppression controlee;
- retention justifiee;
- blocage explicite quand une ressource exige `manual_review_required`.

### Operations Cibles

```ts
privacy.exportSubject(subject)
privacy.planDeleteSubject(subject)
privacy.anonymizeSubject(subject)
privacy.deleteSubject(subject)
```

### Regles Privacy

- Toute ressource avec `subjectRef: true` doit declarer `privacy.subjectRefs`.
- `delete` supprime quand le module le permet.
- `retain` conserve avec justification.
- `replace_with_tombstone` garde l'integrite referentielle sans PII.
- `cancel_then_retain` annule l'etat actif puis conserve l'historique.
- `delete_or_reassign` demande une strategie explicite.
- `manual_review_required` bloque l'automatisation.

## Priorite 3 - Durcir Les Descriptors Governance

Les descriptors actuels sont une premiere base saine. Il faut maintenant les rendre plus precis.

Chantiers :

- verifier chaque champ `read`;
- verifier chaque champ `update`;
- marquer toutes les PII;
- marquer les champs chiffres ou secrets;
- separer clairement read models et ressources persistantes;
- enrichir les metrics utiles;
- definir les transitions disponibles par etat;
- documenter les invariants metier associes aux transitions.

Ressources a revoir en priorite :

- `auth.user`;
- `auth.session`;
- `oauth2.connection`;
- `business.subscription`;
- `business.ledger.transaction`;
- `business.gift_card`;
- `storage.object`.

## Priorite 4 - Contrat Admin/Data/Governance

Stabiliser le contrat entre :

```txt
foundry-data
foundry-governance
foundry-admin
foundry-privacy
```

Questions techniques :

- comment convertir un descriptor `source: data.entity` en liste paginee;
- comment appliquer un `data.patch` avec validation stricte;
- comment brancher ACL/policies sur une mutation admin generique;
- comment exposer les erreurs typiquement admin : forbidden, readonly, invalid field, transition unavailable;
- comment journaliser toute operation admin;
- comment integrer outbox/events aux operations admin.

Objectif : Admin doit pouvoir etre generique sans devenir dangereux.

## Priorite 5 - Extraire Notifications Du Core

Creer plus tard :

```txt
packages/foundry-notifications
```

Le futur package portera :

- types notification;
- repository notification;
- service notification;
- events notification;
- transports email/webhook/in-app sous forme d'adapters.

Core devra conserver seulement les contrats evenementiels necessaires au runtime.

Cette extraction est moins urgente que Admin/Privacy, mais elle reste importante pour garder Core minimal.

## Priorite 6 - Outbox Globale

Stabiliser un runtime outbox global utilisable par tous les modules.

Chantiers :

- contrat outbox commun deja initie;
- adapters par store;
- worker partage;
- retry/backoff;
- dead-letter;
- diagnostics globaux;
- correlation avec observability;
- garantie transactionnelle quand le store le supporte.

Les modules peuvent garder leur outbox interne tant que le contrat global n'est pas assez stable.

## Priorite 7 - Tests De Gouvernance Et Architecture

Tests a ajouter progressivement :

- Admin refuse une ressource sans descriptor Governance.
- Admin refuse un patch sur un champ non declare.
- Admin execute une transition via `runtime.actions`.
- Admin applique policies/ACL/checks avant mutation.
- Privacy produit un plan multi-modules pour un subject.
- Privacy bloque sur `manual_review_required`.
- Privacy respecte `retain`, `delete`, `replace_with_tombstone`, `cancel_then_retain`.
- Les modules ne contiennent aucune route admin.
- Core n'importe aucun module metier.
- Les packages transverses n'importent aucun module metier.

Validation generale :

```txt
npm.cmd run typecheck
npm.cmd test
```

## Ordre Recommande

1. Specifier le contrat minimal de `foundry-admin`.
2. Implementer un `foundry-admin` serveur sans UI, uniquement API generique.
3. Brancher lecture paginee via `runtime.data` + `runtime.governance`.
4. Brancher mutations `data.patch` avec allowed fields.
5. Brancher transitions `runtime.action`.
6. Ajouter audit/event/outbox pour chaque operation admin.
7. Specifier `foundry-privacy`.
8. Implementer export et plan de suppression subject.
9. Extraire notifications du Core.
10. Stabiliser outbox globale.
