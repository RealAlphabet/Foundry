# Foundation Core

Foundation Core est un socle Node.js/TypeScript reutilisable pour ajouter rapidement a un futur produit :

- utilisateurs
- sessions
- OAuth
- TOTP
- audit et evenements
- notifications

Le domaine et les services ne dependent jamais de SQLite. SQLite est l'implementation MVP placee dans `src/infrastructure/sqlite`.

## Demarrage

```bash
npm install
npm run dev
```

Variables utiles :

- `DATABASE_PATH`
- `ENCRYPTION_KEY_HEX`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `DISCORD_CLIENT_ID`
- `DISCORD_CLIENT_SECRET`

## Architecture

```txt
src/
  modules/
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
packages/
  client/
  vue/
```

Les controllers Express deleguent aux services. Les services utilisent uniquement des interfaces de repositories et des ports techniques.

## Documentation

- [Utiliser Foundation Core dans un projet](docs/getting-started.md)
- [Integration serveur](docs/server-integration.md)
- [SDK client](docs/client-sdk.md)
- [API HTTP](docs/http-api.md)
- [Exploitation et securite](docs/operations.md)
- [Security flows](docs/security-flows.md)
- [Passkeys](docs/passkeys.md)
- [Rate limit et captcha](docs/rate-limit-and-captcha.md)
- [Password policy](docs/password-policy.md)
- [Exemple Turnstile complet](docs/examples-turnstile.md)
- [Foundry Business](docs/foundry-business.md)

## API MVP

- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/logout`
- `GET /auth/me`
- `GET /sessions`
- `DELETE /sessions/:id`
- `GET /oauth/:provider/authorize`
- `POST /oauth/:provider/callback`
- `GET /oauth/connections`
- `DELETE /oauth/connections/:id`
- `POST /totp/setup`
- `POST /totp/verify`
- `DELETE /totp`
- `GET /events`

## SDK

```ts
import { FoundationClient } from "@foundation/client";

const client = new FoundationClient({ baseUrl: "http://localhost:3000" });

await client.auth.register({
  email: "ada@example.com",
  username: "ada",
  displayName: "Ada",
  password: "correct horse battery staple"
});

const result = await client.auth.login("ada@example.com", "correct horse battery staple");

if (result.status === "authenticated") {
  const me = await client.auth.me();
}
```
