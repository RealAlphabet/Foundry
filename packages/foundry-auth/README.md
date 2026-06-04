# foundry-auth

Module Auth autonome pour Foundry.

Il porte les responsabilites suivantes :

- users ;
- credentials username/password ;
- sessions ;
- TOTP ;
- backup codes ;
- passkeys ;
- methodes d'authentification ;
- verifiers specialises Auth pour TOTP, backup codes et passkeys ;
- presets Auth construits avec `foundry-security`.

Les primitives generiques de securite interactive vivent dans [`foundry-security`](../foundry-security/README.md) : rate limit, captcha, flow concurrency, `SecurityService`, `SecurityFlowManager` et challenges multiples.

## Crypto

Auth utilise `foundry-crypto` pour chiffrer les secrets TOTP.

```ts
import { AesGcmSecretCipher } from "foundry-crypto";
```

L'ancien export `AesGcmSecretCipher` cote Auth reste une facade de compatibilite, mais les nouveaux imports generiques doivent venir de `foundry-crypto`.

## Docs

- [Auth](docs/auth.md)
- [Spec module](docs/spec.md)
- [Extensibilite long terme](docs/extensibility.md)
- [Security flows](docs/security-flows.md)
- [Rate limit et captcha](docs/rate-limit-and-captcha.md)
- [Turnstile](docs/turnstile.md)
- [Passkeys](docs/passkeys.md)
- [Password policy](docs/password-policy.md)

## Examples

- [Turnstile Express](examples/turnstile-express)
