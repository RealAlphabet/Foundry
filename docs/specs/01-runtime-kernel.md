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
  data?: DataLayer;
  policy?: PolicyEngine;
  acl?: AclEngine;
  observability: Observability;
  mount(path: string, router: Router): void;
}
```

Etat implementation :

- `createFoundryKernel(...)` cree un runtime pur sans Auth/OAuth2 ;
- `createFoundryIdentityPreset(...)` compose la couche identity historique ;
- `createFoundationCore(...)` reste l'alias compatible du preset identity.

Exemple kernel pur :

```ts
const foundry = createFoundryKernel({
  databasePath: "foundry.sqlite"
});

await foundry.register(createStorageModule(...));
```

Exemple identity compatible :

```ts
const foundry = createFoundryIdentityPreset({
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

Lifecycle recommande :

```txt
create runtime
register data module
register policy module
register observability module
register feature modules
start server/workers
shutdown
```

Le kernel doit fournir plus tard :

```ts
runtime.start()
runtime.stop()
runtime.dispose()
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
UnauthorizedError
ForbiddenError
NotFoundError
ConflictError
ValidationError
```

Les modules peuvent definir des erreurs specialisees qui heritent de `DomainError`.

## Contraintes

- Le kernel reste sans dependance metier.
- Le kernel ne depend pas de SQLite.
- Le kernel ne force pas Express a long terme, mais Express peut rester l'adapter HTTP MVP.
- Les modules ne doivent pas acceder aux internals d'un autre module.

## Migration depuis l'etat actuel

L'actuel `createFoundationCore` est conserve comme facade compatible.

La cible reste une composition explicite :

```ts
createFoundryKernel(...)
foundry.register(createDataModule(...))
foundry.register(createAuthModule(...))
foundry.register(createOAuth2Module(...))
```

Une facade temporaire peut conserver l'API actuelle pour compatibilite.
