import type { AuthFlowManager } from "./auth-flow.js";
import type { CaptchaProvider } from "./captcha.js";
import { CaptchaCheck } from "./captcha.js";
import { FlowConcurrencyCheck } from "./flow-concurrency.js";
import { RateLimitCheck, type RateLimitStore } from "./rate-limit.js";
import type { SecurityPolicyMap } from "./security-types.js";

export interface AuthSecurityPresetOptions {
  store: RateLimitStore;
  flowManager: AuthFlowManager;
  captchaProvider?: CaptchaProvider;
}

export function createAuthSecurityPreset(options: AuthSecurityPresetOptions): SecurityPolicyMap {
  const globalAuthLimit = new RateLimitCheck({
    name: "global_auth_limit",
    store: options.store,
    capacity: 10_000,
    refillPeriodMs: 60 * 1000,
    key: () => "auth:global"
  });

  const loginAccountLimit = new RateLimitCheck({
    name: "login_account_limit",
    store: options.store,
    capacity: 20,
    refillPeriodMs: 10 * 60 * 1000,
    key: (ctx) => `login:account:${ctx.userId ?? ctx.email ?? "unknown"}`
  });

  const loginIpLimit = new RateLimitCheck({
    name: "login_ip_limit",
    store: options.store,
    capacity: 100,
    refillPeriodMs: 10 * 60 * 1000,
    key: (ctx) => `login:ip:${ctx.ipAddress ?? "unknown"}`
  });

  const captchaCompletionLimit = new RateLimitCheck({
    name: "captcha_completion_limit",
    store: options.store,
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

  return {
    "auth.login.password": [
      globalAuthLimit,
      loginAccountLimit,
      loginIpLimit,
      new FlowConcurrencyCheck({
        flowManager: options.flowManager,
        maxActive: 5,
        onOverflow: "cancel_oldest"
      }),
      ...(options.captchaProvider
        ? [
            new CaptchaCheck({
              provider: options.captchaProvider,
              shouldChallenge: () => "challenge"
            })
          ]
        : [])
    ],
    "auth.flow.complete:captcha": [
      globalAuthLimit,
      captchaCompletionLimit
    ],
    "security.backupCodes.regenerate": [
      globalAuthLimit,
      new RateLimitCheck({
        name: "backup_codes_regenerate_limit",
        store: options.store,
        capacity: 2,
        refillPeriodMs: 24 * 60 * 60 * 1000,
        key: (ctx) => `backup-codes:user:${ctx.actorId ?? ctx.userId ?? "unknown"}`
      })
    ]
  };
}
