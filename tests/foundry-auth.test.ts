import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createAuthModule } from "../packages/foundry-auth/src/index.js";
import { ActionPipeline, createNoopObservability, FoundryModuleRegistry, type FoundryRuntime } from "../src/index.js";

function setupRuntime() {
  const observability = createNoopObservability();
  const actions = new ActionPipeline({ observability });
  const runtime: FoundryRuntime = {
    app: {} as FoundryRuntime["app"],
    observability,
    actions,
    services: {},
    repositories: {},
    mount() {}
  };
  const modules = new FoundryModuleRegistry({
    runtime,
    providedDependencies: ["foundation-core"]
  });
  runtime.modules = modules;
  return { runtime, modules };
}

test("foundry-auth module registers services and supports register/login", async () => {
  const { runtime, modules } = setupRuntime();
  const authModule = createAuthModule({
    databasePath: ":memory:",
    encryptionKey: randomBytes(32),
    routes: { enabled: false }
  });

  await modules.register(authModule);

  assert.equal(runtime.services.auth, authModule.services?.auth);
  assert.equal(runtime.services.totp, authModule.services?.totp);
  assert.equal(runtime.services.backupCodes, authModule.services?.backupCodes);
  assert.equal(runtime.services.passkeys, authModule.services?.passkeys);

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
});
