# PLAN - Chantier Foundry

## Objectif

Finir le nettoyage architectural avant d'ajouter `foundry-admin` et `foundry-privacy`.

La direction reste :

- Core est un kernel pur.
- Auth, OAuth2, Business, Storage, Identity et Notifications sont des modules/packages.
- Policies, ACL, actions, data, observability et governance sont transverses.
- Les modules declarent leurs ressources, actions, descriptors et routes utilisateur optionnelles.
- Les routes admin sont interdites dans les modules metier.

Le chantier vise a reduire le poids de la codebase, supprimer les derniers couplages inutiles, et rendre les futurs consommateurs Admin/Privacy possibles sans recoupler les modules.

## Principes Verrouilles

- Ne pas ajouter d'abstraction si elle ne retire pas une dette reelle.
- Preferer de petits fichiers par responsabilite claire.
- Les modules metier ne supposent pas que l'authentification vient de `foundry-auth`.
- Les routes utilisateur extraient un subject, construisent un `ActionContext`, puis passent par `runtime.actions`.
- Les decisions d'autorisation restent configurables via policies, ACL, checks et hooks.
- Une entite `foundry-data` n'est jamais administrable ou editable par defaut.
- Une ressource sans descriptor Governance n'est pas administrable.
- Toute mutation sensible doit passer par `runtime.actions`.
- Core ne connait pas Auth, OAuth2, Business, Storage, Identity, Admin, Privacy ou Notifications.

## Etat Actuel

Termine dans ce chantier :

- `PLAN.md` est le plan canonique, l'ancien plan redondant a ete supprime.
- Les docs d'integration publiques utilisent `runtime.http.authGuard` et `runtime.http.subjectResolver`.
- Business ne fallback plus implicitement sur `req.user`.
- Core ne fallback plus sur `req.user` dans les routes events.
- Notifications est extrait dans `packages/foundry-notifications`.
- Core n'exporte plus les types/services/repositories Notifications.
- L'adapter SQLite de `foundry-data` a ete decoupe en helpers schema/query/codec/migrations/errors.
- Les repositories Business catalog et ledger ont ete separes.
- Les mappers Auth ont ete sortis du repository central.
- OAuth2 a un service dedie pour les connexions liees.
- Les descriptors Governance sensibles ont ete durcis.
- Les tests d'architecture couvrent maintenant Notifications et l'absence de dependance `foundry-auth` dans Business/Storage.

Restant non bloquant :

- Continuer le split fin des repositories Auth par domaine.
- Continuer le split fin des repositories Business restants par possession, commerce, subscriptions, promotions, reliability et read models.
- Decouper `ActionPipeline` si son evolution augmente encore.
- Stabiliser l'outbox globale avant d'imposer une migration de tous les modules.
- Implementer plus tard `foundry-admin` et `foundry-privacy`.

## Chantier 1 - Docs Et Surface Publique

- Garder ce fichier comme plan canonique.
- Supprimer les anciens plans redondants.
- Corriger les docs qui presentent encore `requireAuth` ou `req.user.id` comme integration recommandee hors Auth/Identity.
- Documenter `runtime.http.authGuard` et `runtime.http.subjectResolver` comme contrat HTTP transverse.
- Clarifier que `req.user` reste un detail du module Auth et du preset Identity.

## Chantier 2 - Decouplage HTTP/Auth

- Business, Storage et OAuth2 utilisent le contrat HTTP generique du runtime.
- `foundry-auth` branche `runtime.http.authGuard` et `runtime.http.subjectResolver`.
- Les middlewares metier doivent recevoir un subject resolver explicite ou un subject deja resolu.
- Les modules doivent echouer clairement si leurs routes sont activees sans guard/resolver.

## Chantier 3 - Extraction Notifications

Creer :

```txt
packages/foundry-notifications
```

Le package portera :

- types notification ;
- repository notification ;
- service notification ;
- repository SQLite MVP ;
- module Foundry optionnel.

Core conservera seulement les contrats evenementiels necessaires au runtime.

## Chantier 4 - Split Des Gros Fichiers

Fichiers a reduire en priorite :

- `packages/foundry-data/src/sqlite/sqlite-data.ts`
- `packages/foundry-business/src/infrastructure/data/repositories.ts`
- `packages/foundry-auth/src/infrastructure/data/repositories.ts`
- `packages/foundry-oauth2/src/core/oauth-service.ts`
- `src/core/actions/action-pipeline.ts`

Le split doit rester mecanique et preserve les contrats publics.

## Chantier 5 - Governance Pour Admin Et Privacy

Durcir les descriptors existants :

- champs lisibles ;
- champs patchables ;
- PII ;
- secrets ;
- champs readonly ;
- transitions autorisees ;
- read models ;
- metrics ;
- invariants metier.

Ressources prioritaires :

- `auth.user`
- `auth.session`
- `oauth2.connection`
- `business.subscription`
- `business.ledger.transaction`
- `business.gift_card`
- `storage.object`

## Chantier 6 - Admin Futur

Creer plus tard :

```txt
packages/foundry-admin
```

Admin consommera :

- `runtime.governance`
- `runtime.data`
- `runtime.actions`
- policies/ACL/checks/hooks
- `runtime.observability`
- events/outbox

Admin exposera des routes generiques pour listes, details, mutations `data.patch`, transitions `runtime.action`, read models, metrics, exports et audit.

Les routes Admin seront dans `foundry-admin`, jamais dans Auth, OAuth2, Business ou Storage.

## Chantier 7 - Privacy Futur

Creer plus tard :

```txt
packages/foundry-privacy
```

Privacy consommera les descriptors `privacy` pour :

- exporter les donnees d'un subject ;
- produire un plan de suppression multi-modules ;
- anonymiser ;
- supprimer quand possible ;
- retenir avec justification ;
- bloquer sur `manual_review_required`.

Operations cibles :

```ts
privacy.exportSubject(subject)
privacy.planDeleteSubject(subject)
privacy.anonymizeSubject(subject)
privacy.deleteSubject(subject)
```

## Chantier 8 - Outbox Et Observability

- Toutes les mutations importantes doivent emettre un event.
- Les mutations transactionnelles doivent utiliser outbox quand le module en possede une.
- Health et diagnostics passent par `runtime.observability`, pas par des routes locales module.
- Les actions, repositories et operations domaine critiques doivent etre instrumentes minimalement.
- L'outbox globale sera stabilisee apres le nettoyage des modules.

## Ordre D'Execution

1. Nettoyer docs et exemples obsoletes.
2. Finir le decouplage `req.user` hors modules metier.
3. Extraire Notifications du Core.
4. Splitter `foundry-data` SQLite.
5. Splitter repositories Business.
6. Splitter repositories Auth.
7. Splitter OAuth2 service.
8. Durcir les descriptors Governance prioritaires.
9. Verifier outbox/observability module par module.
10. Ajouter ou renforcer les tests d'architecture.
11. Lancer `npm.cmd run typecheck`.
12. Lancer `npm.cmd test`.

## Validation

Les tests doivent confirmer :

- Core n'importe aucun module metier.
- Les packages transverses n'importent aucun module metier.
- Business et Storage n'importent pas `foundry-auth`.
- Storage ne contient aucune route admin.
- OAuth2 reste subject-based.
- Les actions sensibles passent par `ActionPipeline`.
- Les descriptors Governance bloquent les mutations non declarees.
