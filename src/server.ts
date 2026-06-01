import { randomBytes } from "node:crypto";
import { createFoundationCore } from "./foundation.js";

function encryptionKeyFromEnv(): Buffer {
  const value = process.env.ENCRYPTION_KEY_HEX;
  if (!value || value === "replace-with-32-byte-hex-key") {
    return randomBytes(32);
  }
  return Buffer.from(value, "hex");
}

const core = createFoundationCore({
  databasePath: process.env.DATABASE_PATH ?? "foundation.sqlite",
  encryptionKey: encryptionKeyFromEnv(),
  oauth: {
    google:
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
        ? {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET
          }
        : undefined,
    discord:
      process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET
        ? {
            clientId: process.env.DISCORD_CLIENT_ID,
            clientSecret: process.env.DISCORD_CLIENT_SECRET
          }
        : undefined
  }
});

const port = Number(process.env.PORT ?? 3000);
core.app.listen(port, () => {
  console.info(`Foundation Core listening on http://localhost:${port}`);
});
