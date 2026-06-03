# Priorites Core, Storage, Policy Et ACL

## Objectif

Remettre les briques Core/Storage/Policy/ACL dans un ordre d'execution propre, sans dette cachee.

Ce document sert de checklist de travail. Les corrections directes passent avant les extractions structurelles.

## 1. Corriger Les Points Dangereux Existants

Statut: fait

Priorites:

1. Fait: supprimer tout reset automatique de schema dans Storage.
2. Fait: ne jamais supprimer de tables Storage sur erreur de migration.
3. Fait: garder `SQLiteStoragePersistence` alignee avec Business: une base neuve migre, une base incompatible echoue clairement.
4. Fait: verifier par typecheck et tests globaux.

Pourquoi:

Storage ne doit jamais masquer une erreur de schema par une destruction de donnees. Les migrations destructives doivent etre explicites, documentees, et pilotees par le data layer ou par l'operateur.

## 2. Brancher Le Contexte Action Complet Dans Les Security Checks

Statut: fait

Priorites:

1. Fait: ajouter `target` et `request` dans `SecurityContextInput`.
2. Fait: les propager depuis `ActionPipeline.evaluateSecurity`.
3. Fait: les exposer dans `SecurityContext`.
4. Fait: conserver la compatibilite avec les checks existants.
5. Fait: ajouter un test de propagation `target` / `request`.

Pourquoi:

Les checks globaux actuels savent bloquer par action, user, IP ou flow. Pour Storage et les futurs modules, ils doivent aussi pouvoir lire la cible d'action et le contexte HTTP minimal.

## 3. Garder Storage Branche Sur L'Action Pipeline

Statut: fait

Priorites:

1. Fait: verifier que toutes les mutations Storage passent par `runtime.actions.run`.
2. Fait: garder `actions` configurable dans `createStorageModule`.
3. Fait: documenter un exemple de `ActionCheck` Storage dans `examples/foundry-storage-policies`.
4. Fait: enrichir les metadonnees action Storage pour les checks.
5. A faire: clarifier dans la documentation publique que les services directs sont internes ou doivent etre appeles derriere une action.

Pourquoi:

Une route, un worker et un appel serveur doivent avoir le meme point d'autorisation. Sinon un dev protege l'HTTP mais contourne la securite avec un appel service direct.

## 4. Separer Policy Simple Et ACL ABAC

Statut: demarre

Priorites:

1. Fait: definir `foundry-policy` comme moteur global de policies simples.
2. Fait: brancher `foundry-policy` comme etape officielle de l'ActionPipeline.
3. Fait: permettre a Storage de declarer un `PolicySet` par action.
4. Fait: migrer `BusinessPolicyRegistry` pour deleguer a `foundry-policy` en conservant l'API Business.
5. Fait: definir le squelette `foundry-acl` comme moteur ABAC separe.
6. Ne pas mettre de moteur ACL dans Storage.
7. Ne pas laisser Business garder son propre moteur de policies a terme.
8. Garder `SecurityPolicyRegistry` comme compatibilite transitoire pour rate limit, captcha et challenges.

Pourquoi:

Les policies simples repondent a "cette action est-elle acceptable maintenant ?".
L'ACL repond a "ce subject peut-il faire cette action sur cette ressource avec ces attributs ?".
Les deux doivent etre composables, mais pas melangees.

## 5. Formaliser Le Contrat Module

Statut: demarre

Priorites:

1. Fait: etendre `FoundryModule` pour declarer `dependencies`, `data`, `actions`, `policies`, `routes`, `observability`.
2. Fait: laisser `register(runtime)` pour le code imperatif necessaire.
3. Fait: faire evoluer Storage pour exposer ses premieres declarations.
4. A faire: permettre au runtime d'enregistrer les declarations standards.
5. A faire: migrer Storage vers un enregistrement plus declaratif quand le runtime sera pret.

Pourquoi:

Un module Foundry ne doit pas etre seulement une fonction qui monte des routes. Il doit declarer ce qu'il apporte au runtime pour que Core puisse composer les modules sans couplage implicite.

## 6. Sortir Les Gros Domaines Du Core

Statut: a faire

Priorites:

1. Extraire progressivement Auth vers `foundry-auth`.
2. Extraire OAuth2 vers `foundry-oauth2`.
3. Garder Core comme kernel/runtime/action pipeline/observability minimale.
4. Faire dependre les modules de Core, jamais l'inverse.

Pourquoi:

Core doit repondre a "comment les modules s'emboitent ?".
Auth, OAuth2, Business et Storage doivent etre des modules producteurs de capacites, pas des morceaux special-cases dans le kernel.

## 7. Clarifier Les Invariants Storage

Statut: a faire

Priorites:

1. Garder dans Storage les invariants non negociables: ownership minimal, upload session owner, path traversal, taille safe integer, session expiree.
2. Deplacer les decisions variables vers policies/ACL: qui peut lire, uploader, supprimer, utiliser un bucket, depasser un quota.
3. Ajouter des helpers de checks standards Storage sans imposer un modele ACL.

Pourquoi:

Storage doit rester reutilisable. Les invariants protegent l'integrite du module. Les ACL/policies protegent les regles produit.

## Ordre De Travail

1. Supprimer le reset automatique Storage.
2. Propager `target` et `request` dans les security checks.
3. Ajouter un exemple/documentation de policy Storage.
4. Ajouter les premiers types declaratifs au contrat module sans refactor massif.
5. Cadrer `foundry-policy` et `foundry-acl` en packages separes avant implementation lourde.
6. Migrer progressivement Storage/Business vers le contrat module declaratif.
7. Fait: migrer le registry Business vers `foundry-policy`.
8. Fait: creer le squelette `foundry-acl` separe.
9. Fait: migrer les types BusinessPolicyRef/BusinessPolicySet vers des aliases directs de `foundry-policy`.
10. Fait: specifier le chargement de ressources ACL avant branchement dans l'ActionPipeline.
11. Fait: brancher `foundry-acl` dans l'ActionPipeline via `acl: "required" | "optional" | "none"`.
12. Fait: fournir des loaders ACL standards Storage pour bucket, object et upload session.
13. Fait: documenter l'activation ACL Storage avec `acl: "required"`.
14. Fait: fournir des rules ACL standards Storage pour delete, read public/owner et complete upload.
