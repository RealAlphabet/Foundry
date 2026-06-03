# Operations Et Securite

Ce document liste les points transversaux a configurer avant d'utiliser Foundry dans un vrai produit. Les details par domaine vivent dans les packages concernes.

## Secrets

`ENCRYPTION_KEY_HEX` doit etre une cle de 32 octets encodee en hexadecimal, soit 64 caracteres hexadecimaux.

Cette cle est consommee par les modules qui chiffrent des secrets, notamment Auth et OAuth2 :

- secrets TOTP ;
- tokens OAuth2 ;
- materiel sensible lie aux challenges.

Si cette cle est perdue, les secrets chiffres existants ne pourront plus etre lus.

## Sessions

Les sessions appartiennent a `foundry-auth`, pas au kernel.

Le flux par defaut :

1. Auth genere un token aleatoire.
2. Le token clair est retourne au client une seule fois.
3. Le hash du token est stocke.
4. Les requetes suivantes envoient `Authorization: Bearer <token>`.
5. Auth verifie le token, l'expiration et la revocation.

La duree de session est configurable via :

```ts
createFoundryIdentityPreset({
  databasePath: "foundry.sqlite",
  encryptionKey,
  session: {
    ttlMs: 1000 * 60 * 60 * 24 * 14
  }
});
```

## Mots De Passe

Les mots de passe sont hashes par `foundry-auth`. Le code applicatif ne doit jamais manipuler les hashes directement.

Les politiques de mot de passe sont configurables via le module Auth.

## Persistance

SQLite est l'adapter local principal, mais le domaine ne doit pas dependre de SQLite.

Les modules doivent exposer des repositories abstraits. Les schemas declaratifs, migrations et transactions compatibles adapters vivent dans `foundry-data`.

## Audit Et Outbox

Les modules emettent des evenements metier via les contrats `foundry-events`.

Les evenements servent a :

- audit ;
- analytics ;
- monitoring ;
- debugging ;
- dispatch asynchrone via outbox.

Ils ne doivent pas etre la seule source de reconstruction de l'etat metier tant qu'un module ne declare pas explicitement ce modele.

## HTTPS

En production, exposez Foundry uniquement derriere HTTPS. Les bearer tokens, cookies de session, codes OAuth2 et challenges ne doivent pas circuler en clair.

## CORS Et Cookies

Foundry ne force pas une strategie globale.

Deux strategies courantes :

- bearer token gere par le client ;
- cookie HTTP-only gere par une couche API superieure.

Pour une application web publique, privilegiez HTTPS, cookies `HttpOnly`, `Secure`, `SameSite=Lax` ou `SameSite=Strict`, et protection CSRF si necessaire.

## Observability

Le runtime fournit des noops par defaut pour logger, metrics, tracer, health et diagnostics. Cela evite d'imposer Prometheus, OpenTelemetry, Sentry ou Datadog.

Remplacez seulement les ports utiles :

```ts
import { createFoundryKernel } from "foundation-core";
import { ConsoleLogger, MemoryMetricsSink } from "foundry-observability";

const foundry = createFoundryKernel({
  observability: {
    logger: new ConsoleLogger(),
    metrics: new MemoryMetricsSink()
  }
});
```

## Arret Propre

```ts
process.on("SIGTERM", async () => {
  await foundry.stop();
  await foundry.dispose();
});
```

`stop()` arrete les workers. `dispose()` ferme les ressources exposees par le runtime ou les modules.
