# PLAN - Etat Foundry Hors Admin/Privacy

## Objectif

Ce fichier garde l'etat technique reel du socle Foundry et separe clairement :

- ce qui est termine ;
- ce qui reste utile hors Admin/Privacy ;
- ce qui est volontairement mis de cote pour `foundry-admin` et `foundry-privacy`.

## Etat Actuel

Termine :

- Core est un kernel pur.
- Auth, OAuth2, Business, Storage, Identity et Notifications sont separes.
- Notifications vit dans `packages/foundry-notifications`.
- Business et Storage ne dependent plus de `foundry-auth`.
- OAuth2 ne depend plus de `foundry-auth`.
- La crypto transverse vit dans `packages/foundry-crypto`.
- Les routes metier utilisent le contrat HTTP runtime.
- Les repositories Auth sont decoupes par responsabilite.
- Les repositories Business sont decoupes par bounded context.
- `ActionPipeline` est decoupe en helpers internes.
- `foundry-data` est le socle data transverse.
- SQLite est decoupe en store, repository, transaction manager, migration runner et migration context.
- Les migrations couvrent dry-run non-mutant, lock, checksum mismatch, up/down, raw context et cursor pagination stable.
- L'outbox globale expose retry/backoff, dead-letter optionnelle, diagnostics enrichis, instrumentation et repositories `foundry-data`.
- `foundry-observability` expose noops, logger structure, metrics texte, bridge tracer injectable et helper production.
- Governance declare ressources, mutations, transitions, privacy, read models, metrics, sources, parametres et pagination.
- Les tests d'architecture couvrent les frontieres principales.

## Passe Technique Hors Admin/Privacy Realisee

Realise dans cette passe :

- split cible de `foundry-auth/src/core/auth-extensibility.ts` en types, registry, issuer, verifier et providers ;
- split cible de `foundry-oauth2/src/core/oauth-service.ts` avec service dedie aux authorization flows ;
- instrumentation optionnelle des repositories SQLite `foundry-data` ;
- instrumentation optionnelle des providers Storage ;
- instrumentation optionnelle des flows OAuth2 ;
- propagation `correlationId`, `traceId` et `metadata` dans events/outbox ;
- worker outbox observable ;
- docs Events/Data/Auth/Policy/Governance/Observability mises a jour.
- `foundry-crypto` cree pour `SecretCipher` et AES-256-GCM ;
- Storage ne cree plus de SQLite/provider local implicite ;
- Storage module compose uniquement `provider` + repositories/runtime data, sans options `local`/`sqlite` ;
- OAuth2 decouple de Auth via un session issuer structurel ;
- `foundry-events` fournit `foundryOutboxDataEntities`, `createDataOutboxRepository` et `createDataOutboxDeadLetterRepository` ;
- le runtime expose `outboxPublisher` quand une outbox globale est fournie.

## Chantiers Futurs Hors Admin/Privacy

Les fondations sont saines. Les travaux restants hors Admin/Privacy sont maintenant optionnels ou lies a de nouveaux adapters concrets.

Ordre recommande :

1. Ajouter un adapter PostgreSQL prototype pour `foundry-data`.
2. Ajouter un adapter MongoDB prototype si le besoin produit se confirme.
3. Ajouter des packages vendor optionnels : OpenTelemetry, Prometheus, Sentry.
4. Garder en backlog la separation HTTP future :
   - `foundry-auth-express`
   - `foundry-oauth2-express`
   - `foundry-business-express`
   - `foundry-storage-express`

Ce chantier ne doit etre lance que si les routes deviennent trop lourdes, si un usage sans Express devient prioritaire, ou si un autre framework HTTP doit etre supporte.

## Instrumentation

Objectif :

- mesurer les operations centralisees sans imposer de provider.

Deja couvert :

- repositories SQLite generiques ;
- providers Storage ;
- OAuth2 start/complete/link/login ;
- Auth flows via ActionPipeline.

Regles :

- noops par defaut ;
- ports minimaux ou `foundry-observability` deja disponible ;
- pas de secret dans les tags ;
- aucune erreur d'observability ne doit casser l'action metier.

## Events Phase 3

Objectif :

- enrichir les contrats sans forcer une migration de tous les modules.

Deja couvert :

- `correlationId` et `traceId` optionnels dans les events/outbox ;
- diagnostics worker plus explicites ;
- repositories outbox et dead-letter persistants bases sur `foundry-data` ;
- publisher outbox global expose par le runtime.

## 4. Data Adapters Futurs

Objectif :

- rendre le contrat suffisamment clair pour PostgreSQL/MongoDB sans les implementer maintenant.

Cibles :

- documenter les garanties minimales ;
- documenter les comportements de refus explicite ;
- garder les contract tests comme source de verite ;
- eviter toute hypothese SQL dans les packages metier.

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
