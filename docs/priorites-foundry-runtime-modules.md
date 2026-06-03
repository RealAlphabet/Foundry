# Priorites Foundry Runtime Et Modules

Objectif : finir la separation entre kernel, modules identity, data runtime et adapters transversaux sans empiler de nouvelles features sur les dettes de transition.

## 1. OAuth2 via ActionPipeline

Etat actuel : `foundry-oauth2` declare les actions, mais les routes historiques appellent encore directement `OAuthService`.

A faire :

- faire passer les routes OAuth2 du module par `runtime.actions.run(...)` ;
- couvrir `oauth2.connection.start_link`, `oauth2.connection.complete_link`, `oauth2.connection.disconnect`, `oauth2.connection.use` ;
- garder `OAuthService` comme logique metier ;
- retourner `202` pour challenge, `403` pour blocage policy/ACL, `429` pour rate limit ;
- tester qu'une policy bloque avant l'appel provider.

Critere de fin : un developpeur peut brancher policies, rate limits, captcha, hooks et ACL sur les actions OAuth2 sans modifier les routes.

## 2. Kernel Et Preset Identity

Etat actuel : `createFoundationCore(...)` instancie encore Auth/OAuth inline.

A faire :

- introduire `createFoundryKernel(...)` pour le runtime pur ;
- introduire `createFoundryIdentityPreset(...)` pour Auth + OAuth2 + security + routes historiques ;
- garder `createFoundationCore(...)` comme facade compatible ;
- eviter toute dependance du kernel pur vers Business, Storage, Auth ou OAuth2.

Critere de fin : `createFoundryKernel(...)` peut demarrer sans Auth/OAuth2, et `createFoundationCore(...)` reste compatible.

## 3. Data Declarations Auth/OAuth2

Etat actuel : Business/Storage declarent leurs entites, Auth/OAuth2 pas encore.

A faire :

- declarer les entites Auth via `foundry-data` ;
- declarer l'entite OAuth2 connection ;
- faire declarer ces entites par `foundry-auth` et `foundry-oauth2` via `module.data` ;
- ne pas forcer encore la migration complete des repositories historiques.

Critere de fin : le runtime data voit les declarations Auth/OAuth2 et peut les migrer avant `module.register(...)`.

## 4. Extraction Physique Auth/OAuth2

Etat actuel : les packages existent, mais beaucoup de sources vivent encore dans `src/core/*`.

A faire :

- deplacer progressivement les sources Auth vers `packages/foundry-auth/src/*` ;
- deplacer progressivement les sources OAuth2 vers `packages/foundry-oauth2/src/*` ;
- garder les exports Core de compatibilite ;
- ne pas introduire de dependance inverse Core -> Auth/OAuth2 dans le kernel.

Critere de fin : les nouvelles sources canoniques sont dans les packages modules, Core sert de facade de compatibilite.

## 5. SDK Et Docs

Etat actuel : le client expose encore surtout la facade historique.

A faire :

- documenter `createFoundryKernel`, `createFoundryIdentityPreset`, `createFoundationCore` ;
- documenter OAuth2 module + actions + policies ;
- garder `client.oauth` compatible ;
- preparer l'evolution vers un client `oauth2` explicite.

Critere de fin : un developpeur peut choisir entre kernel pur, preset identity et facade compatible sans deviner l'architecture.
