# foundry-auth

Module Auth autonome pour Foundry.

Il porte les responsabilites suivantes :

- users ;
- credentials username/password ;
- sessions ;
- TOTP ;
- backup codes ;
- passkeys ;
- auth flows et challenges ;
- security checks comme rate limit, captcha et concurrence de flows.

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
