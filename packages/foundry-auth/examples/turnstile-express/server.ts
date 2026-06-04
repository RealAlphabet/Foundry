import { randomBytes } from "node:crypto";
import express from "express";
import {
  CaptchaCheck,
  FlowConcurrencyCheck,
  MemoryAuthFlowManager,
  MemoryRateLimitStore,
  RateLimitCheck
} from "foundry-security";
import {
  TurnstileCaptchaProvider
} from "foundry-auth";
import { createFoundryIdentityPreset } from "foundry-identity";

const app = express();
const flowManager = new MemoryAuthFlowManager();
const rateLimitStore = new MemoryRateLimitStore();
const turnstile = new TurnstileCaptchaProvider({
  siteKey: process.env.TURNSTILE_SITE_KEY ?? "1x00000000000000000000AA",
  secretKey: process.env.TURNSTILE_SECRET_KEY ?? "1x0000000000000000000000000000000AA"
});

const globalAuthLimit = new RateLimitCheck({
  name: "global_auth_limit",
  store: rateLimitStore,
  capacity: 10_000,
  refillPeriodMs: 60 * 1000,
  key: () => "auth:global"
});

const loginAccountLimit = new RateLimitCheck({
  name: "login_account_limit",
  store: rateLimitStore,
  capacity: 20,
  refillPeriodMs: 10 * 60 * 1000,
  key: (ctx) => `login:account:${ctx.email ?? "unknown"}`
});

const loginIpLimit = new RateLimitCheck({
  name: "login_ip_limit",
  store: rateLimitStore,
  capacity: 100,
  refillPeriodMs: 10 * 60 * 1000,
  key: (ctx) => `login:ip:${ctx.ipAddress ?? "unknown"}`
});

const captchaCompletionLimit = new RateLimitCheck({
  name: "captcha_completion_rate_limit",
  store: rateLimitStore,
  buckets: (ctx) => [
    {
      key: `captcha:flow:${ctx.flowId ?? "unknown"}`,
      capacity: 5,
      refillPeriodMs: 5 * 60 * 1000
    },
    {
      key: `captcha:ip:${ctx.ipAddress ?? "unknown"}`,
      capacity: 50,
      refillPeriodMs: 10 * 60 * 1000
    }
  ],
  capacity: 1,
  refillPeriodMs: 1000
});

const foundation = await createFoundryIdentityPreset({
  databasePath: process.env.DATABASE_PATH ?? "turnstile-example.sqlite",
  encryptionKey: process.env.ENCRYPTION_KEY_HEX
    ? Buffer.from(process.env.ENCRYPTION_KEY_HEX, "hex")
    : randomBytes(32),
  security: {
    flowManager,
    captchaProviders: [turnstile],
    policies: {
      "auth.login.password": [
        globalAuthLimit,
        loginAccountLimit,
        loginIpLimit,
        new FlowConcurrencyCheck({
          flowManager,
          maxActive: 5,
          onOverflow: "cancel_oldest"
        }),
        new CaptchaCheck({
          provider: turnstile,
          shouldChallenge: () => "challenge"
        })
      ],
      "auth.flow.complete:captcha": [
        globalAuthLimit,
        captchaCompletionLimit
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

await foundation.start();

app.listen(4000, () => {
  console.info("Turnstile example running on http://localhost:4000");
});
