# PLAN - Chantiers Foundry Mis De Cote

## Objectif

Ce fichier garde les specifications a ne pas oublier, mais a ne pas implementer dans la prochaine passe.

Les prochains travaux immediats doivent se concentrer sur les briques transverses restantes :

- `foundry-data` ;
- outbox globale ;
- observability production ;
- governance descriptors ;
- derniers refactors de gros fichiers.

`foundry-admin` et `foundry-privacy` sont volontairement mis de cote ici pour eviter de les melanger avec le chantier technique courant.

## Etat Actuel

Termine :

- Core est un kernel pur.
- Auth, OAuth2, Business, Storage, Identity et Notifications sont separes.
- Notifications vit dans `packages/foundry-notifications`.
- Business et Storage ne dependent plus de `foundry-auth`.
- Les routes metier utilisent le contrat HTTP runtime.
- Les repositories Auth sont decoupes par responsabilite.
- Les repositories Business sont decoupes par bounded context.
- `ActionPipeline` est decoupe en helpers internes.
- L'outbox globale expose retry/backoff, dead-letter optionnelle et diagnostics.
- Les tests d'architecture couvrent les frontieres principales.

Reste a faire hors Admin/Privacy :

- durcir `foundry-data` ;
- terminer l'outbox globale phase 2 ;
- brancher des adapters observability production ;
- enrichir Governance pour read models/metrics executables ;
- reduire quelques fichiers longs restants.

## Mis De Cote - Foundry Admin

Creer plus tard :

```txt
packages/foundry-admin
```

### Role

Admin sera un consommateur generique de descriptors. Il ne possede pas les ressources metier.

Il consommera :

- `runtime.governance` ;
- `runtime.data` ;
- `runtime.actions` ;
- policies, ACL, checks et hooks ;
- `runtime.observability` ;
- events/outbox.

### Regles

- Aucune route admin dans Auth, OAuth2, Business, Storage ou Notifications.
- Une ressource sans descriptor Governance n'est pas administrable.
- Une entite `foundry-data` n'est jamais editable par defaut.
- Une mutation `data.patch` ne touche que les champs declares dans `allowedFields`.
- Une transition passe par `runtime.action`.
- Toute operation admin est auditable.
- Les policies/ACL/checks/hooks s'appliquent avant lecture ou mutation sensible.

### Capacites Cibles

- lister les ressources administrables ;
- lire une ressource ;
- paginer via `foundry-data` ou read model declare ;
- appliquer un patch controle ;
- executer une transition ;
- exposer les metrics/read models declares ;
- produire un audit/event/outbox pour chaque mutation.

### Questions A Stabiliser Plus Tard

- format exact des routes admin generiques ;
- representation des formulaires sans UI imposee ;
- subject admin et contexte d'audit ;
- transitions disponibles selon etat courant ;
- interaction entre ACL et ressources chargees dynamiquement ;
- erreurs admin standardisees : readonly, forbidden, invalid field, transition unavailable.

## Mis De Cote - Foundry Privacy

Creer plus tard :

```txt
packages/foundry-privacy
```

### Role

Privacy exploitera les descriptors Governance/Privacy pour automatiser ou cadrer les operations RGPD.

Operations cibles :

```ts
privacy.exportSubject(subject)
privacy.planDeleteSubject(subject)
privacy.anonymizeSubject(subject)
privacy.deleteSubject(subject)
```

### Regles

- Toute ressource avec `subjectRef: true` doit declarer sa privacy.
- `include` exporte la donnee.
- `exclude` la masque.
- `delete` supprime quand c'est autorise.
- `retain` conserve avec justification.
- `anonymize` supprime les PII mais garde la ligne.
- `replace_with_tombstone` preserve l'integrite referentielle.
- `cancel_then_retain` annule l'actif puis conserve l'historique.
- `delete_or_reassign` demande une strategie explicite.
- `manual_review_required` bloque l'automatisation.

### Capacites Cibles

- export multi-modules d'un subject ;
- plan de suppression avec dependances ;
- anonymisation controlee ;
- suppression controlee ;
- rapport des donnees retenues et raisons de retention ;
- blocage explicite quand revue humaine obligatoire.

### Questions A Stabiliser Plus Tard

- format du rapport RGPD ;
- strategie de tombstone standard ;
- gestion des donnees chiffrees ;
- relation entre privacy, audit et outbox ;
- callbacks module-specific quand une suppression exige une action metier.

## Prochaine Passe Technique Hors Admin/Privacy

Ordre recommande :

1. `foundry-data` production hardening.
2. Outbox globale phase 2.
3. Observability production adapters.
4. Governance read models/metrics executables.
5. Derniers refactors de gros fichiers.

### 1. Foundry Data

- reduire encore `sqlite-data.ts` si possible ;
- stabiliser les contrats adapters ;
- preparer PostgreSQL/MongoDB sans supposer SQL partout ;
- renforcer tests de contrat adapters ;
- documenter clairement les garanties : transactions, migrations, cursor pagination, transformRecords.

### 2. Outbox Globale Phase 2

- definir des adapters persistants de dead-letter ;
- ajouter retry/backoff plus configurable ;
- exposer diagnostics plus detailles ;
- correler dispatch avec observability/traces ;
- permettre aux modules de fournir un adapter outbox compatible sans migration forcee.

### 3. Observability Production

- fournir adapters optionnels OpenTelemetry/Prometheus/logs structures ;
- instrumenter action pipeline, repositories, outbox dispatcher et workers ;
- garder les noops par defaut ;
- documenter comment remplacer les noops.

### 4. Governance Executable

- enrichir les descriptors de read models ;
- enrichir les descriptors de metrics ;
- declarer les parametres attendus ;
- declarer pagination, filtres et sources ;
- garder Governance declaratif, sans logique metier imperative.

### 5. Refactors Restants

Fichiers a surveiller :

- `packages/foundry-data/src/sqlite/sqlite-data.ts`
- `packages/foundry-auth/src/core/auth-extensibility.ts`
- `packages/foundry-oauth2/src/core/oauth-service.ts`
- `packages/foundry-storage/src/core/services.ts`
- `src/foundation.ts`

Ces refactors ne doivent pas creer de nouvelles abstractions publiques sans besoin concret.

