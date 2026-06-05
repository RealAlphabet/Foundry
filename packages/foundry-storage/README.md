# foundry-storage

Module Storage pour Foundry.

Il gere :

- buckets ;
- objets ;
- upload sessions ;
- providers locaux ou S3 compatibles ;
- actions securisables via policies et ACL.

## Configuration explicite

Storage ne cree plus de base SQLite ni de provider local par defaut.

Le developpeur doit fournir :

- des repositories explicites ou un `runtime.data` ;
- et un provider explicite via `provider`.

Exemple avec `runtime.data` :

```ts
const foundry = createFoundryKernel({
  data: { store: new SQLiteDataStore({ path: "app.sqlite" }) }
});

foundry.register(createStorageModule({
  provider: new LocalStorageProvider({
    rootPath: "./uploads",
    publicBaseUrl: "http://localhost:3000/storage/_local",
    routeBasePath: "/storage/_local"
  })
}));
```

Exemple avec repositories explicites :

```ts
foundry.register(createStorageModule({
  repositories,
  provider
}));
```

`LocalStorageProvider.routeBasePath` doit correspondre au router local monte par le module.
Avec le `mountPath` par defaut `/storage`, la route locale attendue est `/storage/_local`.
Si `mountPath` change, configure aussi `routeBasePath`.

## Docs

- [ACL Storage](docs/acl.md)
- [Spec](docs/spec.md)

## Examples

- [Policies Storage](examples/policies)
