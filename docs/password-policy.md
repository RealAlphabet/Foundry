# Password policy

`foundry-auth` permet de remplacer la politique de mot de passe par du code applicatif.

## Interface

```ts
interface PasswordPolicy {
  validate(input: PasswordPolicyInput): Promise<PasswordPolicyResult>;
}
```

Une policy retourne une liste d'issues. Si la liste n'est pas vide, l'inscription est refusee.

## Policy fournie

`foundry-auth` fournit `SimplePasswordPolicy`.

Options :

- `minLength`
- `maxLength`
- `minEntropyBits`
- `requireLowercase`
- `requireUppercase`
- `requireDigit`
- `requireSymbol`
- `forbidEmailLocalPart`
- `forbidUsername`

Exemple :

```ts
await createFoundryIdentityPreset({
  databasePath: "identity.sqlite",
  encryptionKey,
  passwordPolicy: {
    minLength: 12,
    maxLength: 128,
    minEntropyBits: 50,
    forbidEmailLocalPart: true,
    forbidUsername: true
  }
});
```

## Policy custom

```ts
const passwordPolicy = {
  async validate(input) {
    if (input.password.includes("foundation")) {
      return {
        valid: false,
        issues: [
          {
            code: "contains_product_name",
            message: "Password must not contain the product name"
          }
        ]
      };
    }

    return {
      valid: true,
      issues: []
    };
  }
};
```

Puis :

```ts
await createFoundryIdentityPreset({
  databasePath: "identity.sqlite",
  encryptionKey,
  passwordPolicy
});
```
