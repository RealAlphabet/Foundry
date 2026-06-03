# Priorites Foundry Runtime Et Modules

Objectif : finir la separation entre kernel, modules identity, data runtime et adapters transversaux sans empiler de nouvelles features sur les dettes de transition.

## 1. OAuth2 via ActionPipeline

Etat : fait.

Fait :

- faire passer les routes OAuth2 du module par `runtime.actions.run(...)` ;
- couvrir `oauth2.connection.start_link`, `oauth2.connection.complete_link`, `oauth2.connection.disconnect`, `oauth2.connection.use` ;
- garder `OAuthService` comme logique metier ;
- retourner `202` pour challenge, `403` pour blocage policy/ACL, `429` pour rate limit ;
- tester qu'une policy bloque avant l'appel provider.

Critere de fin : un developpeur peut brancher policies, rate limits, captcha, hooks et ACL sur les actions OAuth2 sans modifier les routes.

## 2. Kernel Et Preset Identity

Etat : fait.

Fait :

- introduire `createFoundryKernel(...)` pour le runtime pur ;
- introduire `createFoundryIdentityPreset(...)` dans `foundry-identity` pour Auth + OAuth2 + security ;
- supprimer la facade `createFoundationCore(...)` ;
- eviter toute dependance du kernel pur vers Business, Storage, Auth ou OAuth2.

Critere de fin : `createFoundryKernel(...)` peut demarrer sans Auth/OAuth2.

## 3. Data Declarations Auth/OAuth2

Etat : fait.

Fait :

- declarer les entites Auth via `foundry-data` ;
- declarer l'entite OAuth2 connection ;
- faire declarer ces entites par `foundry-auth` et `foundry-oauth2` via `module.data` ;
- ne pas forcer encore la migration complete des repositories historiques.

Critere de fin : le runtime data voit les declarations Auth/OAuth2 et peut les migrer avant `module.register(...)`.

## 4. Extraction Physique Auth/OAuth2

Etat : partiel.

Reste :

- deplacer progressivement les sources Auth vers `packages/foundry-auth/src/*` ;
- deplacer progressivement les sources OAuth2 vers `packages/foundry-oauth2/src/*` ;
- supprimer progressivement les exports Core de compatibilite une fois les imports internes migrés ;
- ne pas introduire de dependance inverse Core -> Auth/OAuth2 dans le kernel.

Critere de fin : les nouvelles sources canoniques sont dans les packages modules, Core ne contient plus de logique identity.

## 5. SDK Et Docs

Etat : fait pour OAuth2.

Fait :

- documenter `createFoundryKernel` et `createFoundryIdentityPreset` ;
- documenter OAuth2 module + actions + policies ;
- exposer `client.oauth2` sans alias `/oauth`.

Critere de fin : un developpeur peut choisir entre kernel pur et preset identity sans deviner l'architecture.
