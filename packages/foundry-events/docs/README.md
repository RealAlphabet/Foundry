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
  actor: { type: "user", id: "user_123" },
  correlationId: "req_123",
  traceId: "trace_abc"
});
```

`OutboxRepository` est le contrat de stockage transactionnel des evenements a publier plus tard.

`OutboxDispatcher` lit les evenements pending, les publie via `EventBus`, puis les marque comme dispatched.

Les messages outbox peuvent porter :

- `actor` ;
- `correlationId` ;
- `traceId` ;
- `metadata`.

Le dispatcher propage ces champs vers `EventBus.emit`.

## Outbox data-backed

`foundry-events` fournit une implementation basee sur `foundry-data` :

```ts
import {
  foundryOutboxDataEntities,
  createDataOutboxRepository,
  createDataOutboxDeadLetterRepository
} from "foundry-events";

await data.migrate({ entities: foundryOutboxDataEntities });

const outbox = createDataOutboxRepository(data);
const deadLetter = createDataOutboxDeadLetterRepository(data);
```

Ces repositories implementent `OutboxRepository` et `OutboxDeadLetterRepository`.

Le kernel peut recevoir explicitement cette outbox :

```ts
createFoundryKernel({
  events: {
    bus,
    outbox,
    deadLetter
  }
});
```

Quand `events.outbox` est fourni, le runtime expose aussi `runtime.services.outboxPublisher`.
Les modules peuvent ecrire leurs mutations importantes dans cette outbox globale.

## Retry et dead-letter

`createOutboxDispatcher` supporte :

- `maxAttempts` ;
- `backoffMs` ;
- `maxBackoffMs` ;
- strategie `linear` ou `exponential` ;
- repository dead-letter optionnel ;
- diagnostics : pending, dispatched, failed, skippedByBackoff, deadLettered.

`MemoryOutboxDeadLetterRepository` existe pour tests/dev.

Un adapter dead-letter persistant production devra implementer :

```ts
interface OutboxDeadLetterRepository {
  append(message): Promise<void>;
  count?(): Promise<number>;
}
```

Il doit stocker au minimum :

- message original ;
- erreur ;
- nombre de tentatives ;
- date d'echec ;
- correlationId/traceId si presents.

## Worker global

Le kernel peut brancher un worker outbox optionnel.

Ce worker emet des metrics optionnelles :

```txt
foundry.outbox.worker.tick
foundry.outbox.worker.duration_ms
foundry.outbox.worker.dispatched
```

L'observability ne doit jamais casser le dispatch.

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

## Modules

Business garde son outbox propre seulement si aucune outbox globale n'est fournie.

Auth, OAuth2 et Storage utilisent `runtime.services.outboxPublisher` quand il est disponible, sinon ils retombent sur leur EventBus historique.

Cette separation permet :

- d'ecrire donnees metier + outbox dans la meme transaction Business ;
- d'utiliser une outbox globale pour les modules qui partagent `foundry-data` ;
- de garder le dispatcher generique comme point commun.

## Regle

Un module ne doit pas inventer un bus d'evenements incompatible.

Il peut avoir son propre stockage outbox tant que ce stockage implemente `OutboxRepository` et peut etre dispatch via `OutboxDispatcher`.

Les events ne doivent jamais transporter de secrets : tokens OAuth2, backup codes, TOTP secrets, payloads passkey ou provider sessions.
