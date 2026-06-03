# Turnstile Express example

This example shows a complete captcha challenge flow with Foundry Identity and Cloudflare Turnstile.

```bash
npm install
npm run dev
```

Open:

```txt
http://localhost:4000/login.html
```

Environment variables:

```bash
TURNSTILE_SITE_KEY=...
TURNSTILE_SECRET_KEY=...
ENCRYPTION_KEY_HEX=...
DATABASE_PATH=turnstile-example.sqlite
```

The example uses Cloudflare testing keys by default.

Flow:

1. The client calls `POST /foundation/auth/login`.
2. The server returns `challenge_required` with a Turnstile challenge.
3. The browser renders Turnstile.
4. The client calls `POST /foundation/auth/challenges/:flowId/complete`.
5. The client retries login with the same `flowId`.
6. The server sees the completed captcha challenge and continues the login.
