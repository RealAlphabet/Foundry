# Events

Foundation fournit un contrat commun d'evenements via `foundry-events`.

Ce n'est pas un systeme complet d'event sourcing. L'objectif est :

- audit ;
- analytics ;
- monitoring ;
- debugging ;
- integration entre modules.

## Contrats

```ts
import type {
  EventBus,
  EventEnvelope,
  OutboxRepository,
  OutboxDispatcher
} from "foundry-events";
```

`EventBus` est l'interface de publication :

```ts
await eventBus.emit("user.created", payload, {
  actor: { type: "user", id: "user_123" }
});
```

`OutboxRepository` est le contrat de stockage transactionnel des evenements a publier plus tard.

`OutboxDispatcher` lit les evenements pending, les publie via `EventBus`, puis les marque comme dispatched.

## Core

Core expose encore `PersistentEventBus` pour compatibilite.

Il implemente maintenant le contrat `EventBus` commun :

```ts
import { PersistentEventBus } from "foundation-core";
```

Le modele historique Core reste :

```ts
Event {
  id
  actorId
  type
  payload
  createdAt
}
```

## Business

Business garde son outbox propre pour le moment.

Le service `BusinessOutboxService` utilise le dispatcher generique de `foundry-events`, mais les tables Business ne sont pas fusionnees avec les events Core.

Cette separation permet :

- d'ecrire donnees metier + outbox dans la meme transaction Business ;
- de migrer plus tard vers une outbox globale ;
- de laisser Storage, Auth et OAuth2 adopter le meme contrat progressivement.

## Regle

Un module ne doit pas inventer un bus d'evenements incompatible.

Il peut avoir son propre stockage outbox tant que ce stockage implemente `OutboxRepository` et peut etre dispatch via `OutboxDispatcher`.
