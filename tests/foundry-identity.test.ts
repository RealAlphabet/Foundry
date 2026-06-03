import assert from "node:assert/strict";
import test from "node:test";
import { createFoundryIdentityPreset } from "../packages/foundry-identity/src/index.js";

test("foundry identity preset composes auth and oauth2 modules", async () => {
  const foundry = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey: Buffer.alloc(32, 1)
  });

  try {
    assert.equal(foundry.services.auth, foundry.authModule.services?.auth);
    assert.equal(foundry.services.oauth, foundry.oauth2Module.services?.oauth);
    assert.equal(foundry.modules.has("foundry-auth"), true);
    assert.equal(foundry.modules.has("foundry-oauth2"), true);
  } finally {
    foundry.close();
  }
});
