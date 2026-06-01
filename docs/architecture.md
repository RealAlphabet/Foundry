# Architecture

Structure cible :

```txt
src/

  modules/

    users/
    auth/
    oauth/
    totp/
    notifications/
    events/

  core/

    repositories/
    services/
    types/

  infrastructure/

    sqlite/
    crypto/
    oauth/
    logging/

  api/

    controllers/
    middlewares/
    routes/
```

Principes :

* dépendances orientées vers le domaine
* logique métier isolée
* repositories abstraits
* infrastructure interchangeable

Les controllers Express ne doivent contenir aucune logique métier.
