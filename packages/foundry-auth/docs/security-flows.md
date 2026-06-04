# Security flows

`foundry-auth` utilise les flows multi-etapes fournis par `foundry-security`.

Un appel comme `auth.login(email, password)` ne doit pas supposer que la session est toujours creee immediatement. Selon la policy de securite, il peut aussi demander un challenge ou bloquer la requete.

## Resultats possibles

```ts
type AuthFlowResult =
  | {
      status: "authenticated";
      user: User;
      session: PublicSession;
      token: string;
    }
  | {
      status: "challenge_required";
      flowId: string;
      challenges: SecurityChallenge[];
      expiresAt: string;
    }
  | {
      status: "blocked";
      reason: string;
      message?: string;
      retryAfterSeconds?: number;
    };
```

## Decisions de securite

Un `SecurityCheck` peut prendre trois decisions :

```ts
type SecurityDecision =
  | { effect: "allow" }
  | { effect: "deny"; reason: string; message?: string; retryAfterSeconds?: number }
  | {
      effect: "challenge";
      challenge?: SecurityChallenge;
      challenges?: SecurityChallenge[];
      expiresAt?: string;
    };
```

Cela permet de modeliser :

- rate limit atteint ;
- compte suspendu ;
- captcha adaptatif ;
- challenge TOTP ;
- challenge backup code ;
- challenge passkey ;
- challenge custom fourni par le projet consommateur.

## Actions securisees

Les policies sont attachees a des actions nommees :

```txt
auth.register
auth.login.password
auth.session.revoke
security.totp.setup
security.totp.disable
security.passkeys.register
security.passkeys.delete
security.backupCodes.regenerate
```

Chaque action peut avoir sa propre configuration :

```ts
await createFoundryIdentityPreset({
  security: {
    policies: {
      "auth.login.password": [
        passwordLoginRateLimit,
        adaptiveCaptcha
      ],
      "security.backupCodes.regenerate": [
        requireRecentChallenge("totp"),
        backupCodeRegenerationRateLimit
      ]
    }
  }
});
```

## TOTP, passkeys et backup codes

Decisions retenues :

- activer l'A2F signifie activer TOTP ;
- ajouter une passkey exige TOTP actif ;
- ajouter une passkey exige un challenge TOTP complete recemment ;
- une passkey est suffisante comme login complet ;
- TOTP ne peut pas etre desactive tant que des passkeys ou backup codes actifs existent ;
- les backup codes sont visibles une seule fois ;
- les backup codes sont stockes hashes ;
- regenerer les backup codes invalide les anciens ;
- regenerer les backup codes exige un challenge fort recent.

## Captcha adaptatif

Le captcha n'est pas un middleware global.

C'est un challenge possible retourne par un `SecurityCheck`.

Exemple :

```ts
const adaptiveCaptcha = new CaptchaCheck({
  provider: turnstile,
  shouldChallenge: async (ctx) => {
    if (ctx.metadata.failedAttempts > 3) return "challenge";
    return "allow";
  }
});
```

Le client recoit :

```json
{
  "status": "challenge_required",
  "flowId": "uuid",
  "challenges": [
    {
      "type": "captcha",
      "provider": "turnstile",
      "siteKey": "..."
    }
  ],
  "expiresAt": "..."
}
```

Le flow de completion de challenge est partage par TOTP, backup code, passkey, captcha et challenges custom.
