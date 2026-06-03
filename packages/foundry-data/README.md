# foundry-data

Data layer declaratif pour Foundry.

Il fournit les primitives de :

- schema d'entites ;
- migrations up/down ;
- operations de rename/drop portables ;
- transactions ;
- adapters comme SQLite.

Le package ne suppose pas que tous les moteurs sont SQL. Chaque adapter choisit sa meilleure strategie : operation native, rebuild, copy-on-write, batch update ou refus explicite si la garantie n'est pas disponible.

## Docs

- [Guide](docs/README.md)
- [Spec](docs/spec.md)

## Examples

- [SQLite](examples/sqlite)
