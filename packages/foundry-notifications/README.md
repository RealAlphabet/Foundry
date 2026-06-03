# foundry-notifications

Module Notifications de Foundry.

Ce package porte les primitives notification hors du kernel :

- types notification ;
- repository abstrait ;
- service d'enqueue ;
- repository SQLite MVP ;
- module Foundry optionnel.

Core ne connait pas les notifications. Un produit ou preset peut enregistrer ce module seulement quand il en a besoin.

```ts
import { createNotificationsModule, SQLiteNotificationRepository } from "foundry-notifications";

const notifications = createNotificationsModule({
  repository: new SQLiteNotificationRepository(db)
});

await foundry.register(notifications);
```

