# foundry-crypto

Primitives crypto transverses pour Foundry.

Le package ne depend pas de Core, Auth ou OAuth2.

## SecretCipher

```ts
import { AesGcmSecretCipher } from "foundry-crypto";

const cipher = new AesGcmSecretCipher(encryptionKey);
const encrypted = await cipher.encrypt("secret");
const plain = await cipher.decrypt(encrypted);
```

`AesGcmSecretCipher` exige une cle de 32 bytes et utilise AES-256-GCM.

Auth l'utilise pour TOTP. OAuth2 l'utilise pour les tokens et les flows. Core ne contient pas de crypto.
