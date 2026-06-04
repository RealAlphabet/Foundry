import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import {
  authActionNames,
  createAuthModule,
  SecurityController,
  type AuthMethodProvider,
  type PasskeyAssertionVerifier
} from "../packages/foundry-auth/src/index.js";
import { FoundryDataRuntime, SQLiteDataStore } from "../packages/foundry-data/src/index.js";
import { GovernanceRegistry } from "../packages/foundry-governance/src/index.js";
import { ActionPipeline, createNoopObservability, FoundryModuleRegistry, type FoundryRuntime } from "../src/index.js";

function setupRuntime() {
  const observability = createNoopObservability();
  const actions = new ActionPipeline({ observability });
  const data = new FoundryDataRuntime({ store: new SQLiteDataStore({ path: ":memory:" }) });
  const governance = new GovernanceRegistry();
  const runtime: FoundryRuntime = {
    app: {} as FoundryRuntime["app"],
    observability,
    governance,
    http: {},
    actions,
    data,
    services: {},
    repositories: {},
    mount() {}
  };
  const modules = new FoundryModuleRegistry({
    runtime,
    providedDependencies: ["foundation-core", "foundry-data"]
  });
  runtime.modules = modules;
  return { runtime, modules, data };
}

test("foundry-auth module registers services and supports register/login", async () => {
  const { runtime, modules, data } = setupRuntime();
  const authModule = createAuthModule({
    encryptionKey: randomBytes(32),
    routes: { enabled: false }
  });

  await modules.register(authModule);

  assert.equal(runtime.services.auth, authModule.services?.auth);
  assert.equal(runtime.services.totp, authModule.services?.totp);
  assert.equal(runtime.services.backupCodes, authModule.services?.backupCodes);
  assert.equal(runtime.services.passkeys, authModule.services?.passkeys);
  assert.equal(runtime.services.sessionIssuer, authModule.services?.sessionIssuer);
  assert.equal(runtime.services.authMethods, authModule.services?.methods);

  const registered = await authModule.services!.auth.register({
    email: "ada@example.test",
    username: "ada",
    displayName: "Ada",
    password: "correct horse battery staple"
  });
  const loggedIn = await authModule.services!.auth.login({
    email: "ada@example.test",
    password: "correct horse battery staple"
  });

  assert.equal(registered.user.email, "ada@example.test");
  assert.equal(loggedIn.user.id, registered.user.id);
  authModule.close?.();
  await data.store.close?.();
});

test("foundry-auth module exposes custom auth method providers", async () => {
  const { runtime, modules, data } = setupRuntime();
  const customMethod: AuthMethodProvider = {
    name: "custom.login",
    action: "auth.login.custom",
    async start() {
      return {
        status: "blocked",
        reason: "custom_method_called",
        message: "Custom method called"
      };
    }
  };
  const authModule = createAuthModule({
    encryptionKey: randomBytes(32),
    routes: { enabled: false },
    methods: [customMethod]
  });

  await modules.register(authModule);

  const result = await authModule.services!.methods.get("custom.login")!.start({});
  assert.equal(result.status, "blocked");
  assert.equal(result.reason, "custom_method_called");
  assert.equal(runtime.services.authMethods, authModule.services?.methods);

  await data.store.close?.();
});

test("foundry-auth supports passkey login as a complete auth method", async () => {
  const { modules, data } = setupRuntime();
  const verifier: PasskeyAssertionVerifier = {
    async verify(assertion) {
      const payload = assertion.payload as { challenge?: string };
      return { verified: payload.challenge === assertion.expectedChallenge, counter: 2 };
    }
  };
  const authModule = createAuthModule({
    encryptionKey: randomBytes(32),
    routes: { enabled: false },
    passkeys: { assertionVerifier: verifier }
  });

  await modules.register(authModule);

  const registered = await authModule.services!.auth.register({
    email: "passkey-login@example.test",
    username: "passkey-login",
    displayName: "Passkey Login",
    password: "correct horse battery staple"
  });
  assert.equal(registered.status, "authenticated");

  await authModule.repositories!.passkeys.create({
    userId: registered.user.id,
    credentialId: "credential-1",
    name: "Laptop",
    publicKey: "public-key",
    counter: 1
  });

  const started = await authModule.services!.auth.startPasskeyLogin({
    context: { ipAddress: "127.0.0.1" }
  });
  assert.equal(started.status, "challenge_required");
  const challenge = started.challenges.find((candidate) => candidate.type === "passkey");
  assert.ok(challenge);

  const completed = await authModule.services!.auth.completePasskeyLogin({
    flowId: started.flowId,
    credentialId: "credential-1",
    payload: (challenge.payload ?? {}),
    context: { ipAddress: "127.0.0.1" }
  });

  assert.equal(completed.status, "authenticated");
  assert.equal(completed.user.id, registered.user.id);
  assert.ok(completed.token);

  const passkey = await authModule.repositories!.passkeys.findByCredentialId("credential-1");
  assert.equal(passkey?.counter, 2);

  await data.store.close?.();
});

test("foundry-auth session ttl is configurable", async () => {
  const { modules, data } = setupRuntime();
  const authModule = createAuthModule({
    encryptionKey: randomBytes(32),
    routes: { enabled: false },
    session: { ttlMs: 1_000 }
  });

  await modules.register(authModule);

  const before = Date.now();
  const registered = await authModule.services!.auth.register({
    email: "ttl@example.test",
    username: "ttl",
    displayName: "TTL",
    password: "correct horse battery staple"
  });
  const expiresAt = new Date(registered.session.expiresAt).getTime();

  assert.ok(expiresAt >= before + 1_000);
  assert.ok(expiresAt < before + 5_000);

  await data.store.close?.();
});

test("foundry-auth rejects invalid session ttl", async () => {
  const { modules, data } = setupRuntime();
  const authModule = createAuthModule({
    encryptionKey: randomBytes(32),
    routes: { enabled: false },
    session: { ttlMs: 0 }
  });

  await assert.rejects(
    () => modules.register(authModule),
    /session\.ttlMs must be a positive safe integer/
  );

  await data.store.close?.();
});

test("foundry-auth action options can block password login before credentials", async () => {
  const { modules, data } = setupRuntime();
  const authModule = createAuthModule({
    encryptionKey: randomBytes(32),
    routes: { enabled: false },
    actions: {
      [authActionNames.loginPassword]: {
        checks: [
          {
            name: "auth.login.check.denied",
            evaluate() {
              return { effect: "deny", reason: "auth_login_check_denied", message: "Auth login check denied" };
            }
          }
        ]
      }
    }
  });

  await modules.register(authModule);
  const result = await authModule.services!.auth.login({
    email: "missing@example.test",
    password: "correct horse battery staple"
  });

  assert.equal(result.status, "blocked");
  assert.equal(result.reason, "auth_login_check_denied");
  await data.store.close?.();
});

test("foundry-auth security endpoints run configurable actions before service handlers", async () => {
  let regenerateCalled = false;
  const actions = new ActionPipeline({
    definitions: [
      {
        name: authActionNames.backupCodesRegenerate,
        checks: [
          {
            name: "auth.backup-codes.denied",
            evaluate() {
              return {
                effect: "deny",
                reason: "auth_backup_codes_denied",
                message: "Backup code regeneration denied"
              };
            }
          }
        ]
      }
    ]
  });
  const controller = new SecurityController(
    { isEnabled: async () => false } as any,
    {
      metadata: async () => ({ remaining: 0 }),
      regenerate: async () => {
        regenerateCalled = true;
        return { codes: ["never"] };
      }
    } as any,
    { list: async () => [], register: async () => ({}), delete: async () => undefined } as any,
    actions
  );
  const res = createTestResponse();

  await controller.regenerateBackupCodes(createAuthenticatedRequest("POST", "/security/backup-codes/regenerate") as any, res as any);

  assert.equal(regenerateCalled, false);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, {
    status: "blocked",
    reason: "auth_backup_codes_denied",
    message: "Backup code regeneration denied",
    retryAfterSeconds: undefined
  });
});

function createAuthenticatedRequest(method: string, path: string) {
  return {
    method,
    path,
    ip: "127.0.0.1",
    route: { path },
    user: { id: "user-1", email: "user@example.test" },
    session: { id: "session-1" },
    header(name: string) {
      return name.toLowerCase() === "user-agent" ? "foundry-test" : undefined;
    }
  };
}

function createTestResponse() {
  return {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    }
  };
}
