# PLAN - Standardisation Des Modules Foundry

## Objectif

Rendre les modules Foundry plus homogenes, extensibles et maintenables sans lancer le chantier futur `foundry-*-express`.

Le format cible d'un module est :

```txt
src/
  core/
  api/
  infrastructure/
  policies/
  acl/
  governance.ts
  entities.ts
  actions.ts
  module.ts
  index.ts
```

Tous les dossiers ne sont pas obligatoires, mais leur responsabilite doit etre stable.

## Decisions

- `foundation-core` reste un kernel batteries-included.
- Les routes restent dans les packages actuels, dans `api/`, et restent optionnelles.
- Les dossiers `core/` ne dependent jamais d'Express.
- Les modules doivent declarer autant que possible leurs `dependencies`, `data`, `governance`, `actions`, `routes`, `observability`.
- `foundry-security` reste transverse et branchable sans Auth.
- Les defaults SQLite pratiques peuvent rester temporairement, mais doivent etre marques comme DX et pas comme contrat domaine.
- Le chantier `foundry-*-express` reste en backlog.

## Chantiers Realises

1. Fait - Ajouter des types communs dans Core :
   - `ModuleActionOptions`
   - `ModuleRoutesOptions`
   - helpers pour appliquer les overrides action.
2. Fait - Aligner Auth, OAuth2, Business et Storage sur les types communs.
3. Fait - Aligner Business sur le format des autres modules :
   - `version`
   - `dependencies`
   - `data`
   - `governance`
   - `actions`
   - `routes`
   - `observability`
4. Fait - Factoriser l'instrumentation repositories/providers :
   - instrumentation repository generique
   - instrumentation provider Storage avec tags stables
5. Fait - Clarifier docs et exports :
   - `core` sans Express
   - `api` optionnel
   - `module.ts` compose
   - `infrastructure` porte les adapters
6. Fait - Ajouter tests :
   - manifest Business declare dependencies/data/routes/observability
   - routes Business desactivables
   - instrumentation factorisee garde les memes metrics
   - architecture `core/` sans Express

## Backlog Important

Ne pas implementer maintenant :

```txt
foundry-auth-express
foundry-oauth2-express
foundry-business-express
foundry-storage-express
```

Ce chantier deviendra prioritaire seulement si :

- les routes deviennent trop lourdes ;
- un usage sans Express devient central ;
- un autre framework HTTP doit etre supporte ;
- les packages publies doivent etre strictement framework-agnostic.
