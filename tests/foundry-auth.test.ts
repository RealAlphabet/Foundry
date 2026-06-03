import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createAuthModule } from "../packages/foundry-auth/src/index.js";
import { FoundryDataRuntime, SQLiteDataStore } from "../packages/foundry-data/src/index.js";
import { ActionPipeline, createNoopObservability, FoundryModuleRegistry, type FoundryRuntime } from "../src/index.js";

function setupRuntime() {
  const observability = createNoopObservability();
  const actions = new ActionPipeline({ observability });
  const data = new FoundryDataRuntime({ store: new SQLiteDataStore({ path: ":memory:" }) });
  const runtime: FoundryRuntime = {
    app: {} as FoundryRuntime["app"],
    observability,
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
