import { randomBytes } from "node:crypto";
import express from "express";
import {
  CaptchaCheck,
  MemoryRateLimitStore,
  RateLimitCheck,
  TurnstileCaptchaProvider,
  createFoundationCore
} from "foundation-core";

const app = express();
const rateLimitStore = new MemoryRateLimitStore();
const turnstile = new TurnstileCaptchaProvider({
  siteKey: process.env.TURNSTILE_SITE_KEY ?? "1x00000000000000000000AA",
  secretKey: process.env.TURNSTILE_SECRET_KEY ?? "1x0000000000000000000000000000000AA"
});

const foundation = createFoundationCore({
  databasePath: process.env.DATABASE_PATH ?? "turnstile-example.sqlite",
  encryptionKey: process.env.ENCRYPTION_KEY_HEX
    ? Buffer.from(process.env.ENCRYPTION_KEY_HEX, "hex")
    : randomBytes(32),
  security: {
    captchaProviders: [turnstile],
    policies: {
      "auth.login.password": [
        new RateLimitCheck({
          name: "login_rate_limit",
          store: rateLimitStore,
          capacity: 5,
          refillPeriodMs: 10 * 60 * 1000,
          key: (ctx) => [
            `login:ip:${ctx.ipAddress ?? "unknown"}`,
            `login:email:${ctx.email ?? "unknown"}`
          ]
        }),
        new CaptchaCheck({
          provider: turnstile,
          shouldChallenge: (ctx) => (ctx.flowId ? "allow" : "challenge")
        })
      ],
      "auth.flow.complete:captcha": [
        new RateLimitCheck({
          name: "captcha_completion_rate_limit",
          store: rateLimitStore,
          capacity: 5,
          refillPeriodMs: 5 * 60 * 1000,
          key: (ctx) => `captcha:flow:${ctx.flowId ?? "unknown"}`
        })
      ]
    }
  },
  passwordPolicy: {
    minLength: 10,
    maxLength: 128,
    minEntropyBits: 45,
    forbidEmailLocalPart: true,
    forbidUsername: true
  }
});

app.use("/foundation", foundation.app);
app.use(express.static("public"));

app.listen(4000, () => {
  console.info("Turnstile example running on http://localhost:4000");
});
