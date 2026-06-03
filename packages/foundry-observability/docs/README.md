# Observability

## Objectif

Fournir une observability transverse sans imposer un provider.

Les modules doivent pouvoir produire logs, metrics, traces, health et diagnostics via des contrats communs.

## Package

```txt
foundry-observability
foundry-observability-opentelemetry
foundry-observability-prometheus
foundry-observability-sentry
```

Etat actuel :

- `foundry-observability` existe ;
- `createNoopObservability` reste le defaut ;
- `ConsoleLogger` fournit un logger JSON structure optionnel ;
- `MemoryMetricsSink` fournit des metrics en memoire pour dev/tests ;
- le kernel expose `/health/details` et `/diagnostics` ;
- le kernel enregistre health/diagnostics outbox si une outbox globale est configuree ;
- les adapters OpenTelemetry, Prometheus et Sentry restent hors cycle actuel.

## Contrats

```ts
interface FoundryObservability {
  logger: Logger;
  metrics: MetricsSink;
  tracer: Tracer;
  health: HealthCheckRegistry;
  diagnostics: DiagnosticsRegistry;
}
```

## Noop par defaut

`foundry-observability` fournit `createNoopObservability`.

Le kernel l'utilise par defaut.

Raisons :

- zero vendor obligatoire ;
- cout runtime minimal ;
- tests simples ;
- adoption progressive.

Exemple dev :

```ts
import { ConsoleLogger, MemoryMetricsSink } from "foundry-observability";

const metrics = new MemoryMetricsSink();

const foundry = createFoundryKernel({
  observability: {
    logger: new ConsoleLogger({ level: "info" }),
    metrics
  }
});
```

## Metrics standards

Noms recommandes :

```txt
foundry.action.duration_ms
foundry.action.denied
foundry.repository.query.duration_ms
foundry.repository.query.errors
foundry.outbox.pending
foundry.business.purchase.completed
foundry.auth.login.attempt
```

## Health

Exemples :

- data adapter reachable ;
- outbox backlog ;
- rate limit store ;
- storage provider ;
- oauth2 provider config ;
- worker status.

## Diagnostics

Diagnostics pour admin :

- outbox pending ;
- active auth flows ;
- quotes open/expired ;
- subscriptions due ;
- repository latency ;
- policy denials by action.

## Contraintes

- pas de secrets dans logs/metrics ;
- tags limites ;
- traces sampleables ;
- sinks non bloquants si possible ;
- erreurs observability ne doivent pas casser l'action metier sauf configuration explicite.

## Migration depuis l'etat actuel

L'observability a ete extraite dans `foundry-observability`.

Reste a faire :

- remplacer progressivement les imports internes `foundation-core` par `foundry-observability` dans les modules ;
- ajouter adapters optionnels plus tard.
