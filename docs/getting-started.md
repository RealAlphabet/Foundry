# Getting Started

Ce guide montre comment utiliser Foundry dans un produit.

## Choisir Le Point D'Entree

Pour un produit qui veut un systeme utilisateur complet :

```ts
import { randomBytes } from "node:crypto";
import { createFoundryIdentityPreset } from "foundry-identity";

const foundry = await createFoundryIdentityPreset({
  databasePath: "foundry.sqlite",
  encryptionKey: process.env.ENCRYPTION_KEY_HEX
    ? Buffer.from(process.env.ENCRYPTION_KEY_HEX, "hex")
    : randomBytes(32),
  session: {
    ttlMs: 1000 * 60 * 60 * 24 * 14
  }
});

await foundry.start();
```

Pour composer vous-meme les modules :

```ts
import { createFoundryKernel } from "foundation-core";
import { createAuthModule } from "foundry-auth";
import { createOAuth2Module } from "foundry-oauth2";
import { createBusinessModule } from "foundry-business";

const foundry = createFoundryKernel();

await foundry.register(createAuthModule({ encryptionKey }));
await foundry.register(createOAuth2Module({ encryptionKey, providers: [] }));
await foundry.register(createBusinessModule());
await foundry.start();
```

## Installer Localement

Dans ce depot :

```bash
npm install
npm run typecheck
npm test
```

Les workspaces exposent les packages Foundry en local. Un produit externe peut les consommer via `file:` tant que les packages ne sont pas publies.

## Ajouter Une Route Metier

```ts
import express from "express";
import { requireAuth } from "foundry-auth";

const app = express();

app.use("/foundry", foundry.app);

app.post("/api/projects", requireAuth(foundry.authModule.services!.auth), async (req, res) => {
  res.status(201).json({
    owner: { type: "user", id: req.user!.id },
    name: req.body.name
  });
});
```

## Lire Ensuite

- Architecture globale : [architecture.md](architecture.md)
- Integration serveur : [server-integration.md](server-integration.md)
- Operations : [operations.md](operations.md)
- Auth : [foundry-auth](../packages/foundry-auth/README.md)
- OAuth2 : [foundry-oauth2](../packages/foundry-oauth2/README.md)
- Business : [foundry-business](../packages/foundry-business/README.md)
- Storage : [foundry-storage](../packages/foundry-storage/README.md)
