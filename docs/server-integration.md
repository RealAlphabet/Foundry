# Integration Serveur

Foundry peut etre lance comme service dedie ou embarque dans une API Express existante.

## Service Dedie

```ts
import { randomBytes } from "node:crypto";
import { createFoundryIdentityPreset } from "foundry-identity";

const foundry = await createFoundryIdentityPreset({
  databasePath: process.env.DATABASE_PATH ?? "foundry.sqlite",
  encryptionKey: process.env.ENCRYPTION_KEY_HEX
    ? Buffer.from(process.env.ENCRYPTION_KEY_HEX, "hex")
    : randomBytes(32)
});

await foundry.start();

foundry.app.listen(Number(process.env.PORT ?? 3000));
```

## Module Embarque Dans Express

```ts
import express from "express";
import { requireAuth } from "foundry-auth";

const app = express();

app.use(express.json());
app.use("/foundry", foundry.app);

app.get("/api/private", requireAuth(foundry.authModule.services!.auth), (req, res) => {
  res.json({
    userId: req.user!.id,
    sessionId: req.session!.id
  });
});
```

Les routes Identity sont alors disponibles sous :

```txt
/foundry/auth/login
/foundry/auth/me
/foundry/sessions
/foundry/oauth2/:providerKey/login/authorize
/foundry/oauth2/:providerKey/login/callback
/foundry/oauth2/connections
```

## Lifecycle

```ts
process.on("SIGTERM", async () => {
  await foundry.stop();
  await foundry.dispose();
});
```

`start()` demarre les workers de modules. `stop()` les arrete. `dispose()` ferme les ressources persistantes quand le module les expose.

## Kernel Sans Identity

```ts
import { createFoundryKernel } from "foundation-core";
import { createStorageModule } from "foundry-storage";

const foundry = createFoundryKernel();

await foundry.register(createStorageModule({ routes: { enabled: false } }));
await foundry.start();
```

Ce mode sert aux runtimes specialises, workers, tests de modules, ou compositions sans authentification.
