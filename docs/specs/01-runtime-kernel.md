# Runtime Kernel

## Objectif

`foundry-kernel` est le minimum commun.

Il charge les modules, fournit les registries, monte les routes optionnelles et orchestre les actions.

Il ne contient aucune feature metier.

## Runtime

Le runtime expose :

```ts
interface FoundryRuntime {
  services: ServiceRegistry;
  repositories: RepositoryRegistry;
  modules: ModuleRegistry;
  actions: ActionRunner;
  lifecycle: RuntimeLifecycle;
  data?: DataLayer;
  policy?: PolicyEngine;
  acl?: AclEngine;
  observability: Observability;
  mount(path: string, router: Router): void;
}
```

Etat implementation :

- `createFoundryKernel(...)` cree un runtime pur sans Auth/OAuth2 ;
- `createFoundryIdentityPreset(...)` vit dans `foundry-identity` et compose Auth + OAuth2 ;
- `foundation-core` ne fournit plus de facade identity compatible.

Exemple kernel pur :

```ts
const foundry = createFoundryKernel({
  data: {
    store
  }
});

await foundry.register(createStorageModule(...));
```

Exemple identity :

```ts
import { createFoundryIdentityPreset } from "foundry-identity";

const foundry = await createFoundryIdentityPreset({
  databasePath: "identity.sqlite",
  encryptionKey
});
```

Les registries sont ouvertes :

```ts
runtime.services.auth
runtime.services.business
runtime.services.storage
```

Mais un module ne doit pas supposer qu'un autre module existe, sauf si sa configuration l'exige explicitement.

## Module registration

Un module expose :

```ts
interface FoundryModule {
  name: string;
  version?: string;
  register(runtime: FoundryRuntime): void | Promise<void>;
}
```

Le kernel appelle `register` dans l'ordre fourni par le developpeur.

Un module peut :

- enregistrer des services ;
- declarer des entites data ;
- enregistrer des actions ;
- monter des routes ;
- enregistrer health checks et diagnostics ;
- exposer des hooks.

## Lifecycle

Etat implementation : le kernel expose maintenant :

```ts
await foundry.start();
await foundry.stop();
await foundry.dispose();
```

Les modules peuvent declarer des workers :

```ts
const module = {
  name: "foundry-example",
  workers: [
    {
      name: "example.worker",
      start() {},
      stop() {},
      dispose() {}
    }
  ],
  register(runtime) {}
};
```

Le runtime demarre les workers dans l'ordre d'enregistrement et les arrete/libere en ordre inverse.

Lifecycle recommande :

```txt
create runtime
register data module
register policy module
register observability module
register feature modules
foundry.start()
start HTTP server
shutdown HTTP server
foundry.stop()
foundry.dispose()
```

## Routes optionnelles

Chaque module peut fournir des routes pretes a l'emploi.

Le developpeur doit pouvoir :

```ts
createBusinessModule({
  routes: {
    enabled: false
  }
});
```

Ou :

```ts
createBusinessModule({
  routes: {
    enabled: true,
    mountPath: "/business"
  }
});
```

Les routes module doivent passer par l'action pipeline pour les actions sensibles.

## Erreurs

Le kernel definit des erreurs communes :

```ts
DomainError
NotFoundError
ConflictError
```

Les modules peuvent definir des erreurs specialisees qui heritent de `DomainError`.
L'erreur HTTP 401 specialisee appartient a `foundry-auth`.

## Contraintes

- Le kernel reste sans dependance metier.
- Le kernel ne depend pas de SQLite.
- Le kernel ne force pas Express a long terme, meme si Express reste l'adapter HTTP actuel.
- Les modules ne doivent pas acceder aux internals d'un autre module.

## Migration depuis l'etat actuel

La composition explicite devient :

```ts
createFoundryKernel(...)
foundry.register(createAuthModule(...))
foundry.register(createOAuth2Module(...))
foundry.register(createStorageModule(...))
```
