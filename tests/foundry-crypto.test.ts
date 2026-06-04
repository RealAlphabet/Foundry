import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { AesGcmSecretCipher } from "foundry-crypto";

test("foundry-crypto AES-GCM encrypts and decrypts secrets", async () => {
  const cipher = new AesGcmSecretCipher(randomBytes(32));
  const encrypted = await cipher.encrypt("secret-value");

  assert.notEqual(encrypted, "secret-value");
  assert.equal(await cipher.decrypt(encrypted), "secret-value");
});

test("foundry-crypto AES-GCM rejects invalid keys and ciphertext", async () => {
  assert.throws(() => new AesGcmSecretCipher(randomBytes(16)), /AES-256-GCM requires a 32-byte key/);

  const cipher = new AesGcmSecretCipher(randomBytes(32));
  await assert.rejects(() => cipher.decrypt("invalid"), /Invalid cipher text/);
});
