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

- des repositories explicites, un `runtime.data`, ou `sqlite` explicitement ;
- et un provider explicite via `provider` ou `local`.

Exemple avec `runtime.data` :

```ts
const foundry = createFoundryKernel({
  data: { store: new SQLiteDataStore({ path: "app.sqlite" }) }
});

foundry.register(createStorageModule({
  local: {
    rootPath: "./uploads",
    publicBaseUrl: "http://localhost:3000/storage/_local"
  }
}));
```

Exemple avec repositories explicites :

```ts
foundry.register(createStorageModule({
  repositories,
  provider
}));
```

## Docs

- [ACL Storage](docs/acl.md)
- [Spec](docs/spec.md)

## Examples

- [Policies Storage](examples/policies)
