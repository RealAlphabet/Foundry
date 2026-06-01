# Data Layer

SQLite est utilisé pour le MVP.

Contraintes :

* WAL activé
* transactions utilisées correctement
* indexation propre

Le domaine ne doit jamais dépendre directement de SQLite.

Exemple :

```ts
interface UserRepository {
  create(...)
  getById(...)
  getByEmail(...)
  update(...)
}
```

Implémentations :

```ts
SQLiteUserRepository
MongoUserRepository
PostgresUserRepository
```

Les services utilisent uniquement les interfaces.

Jamais les implémentations concrètes.
