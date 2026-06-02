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

## Contrats

```ts
interface Observability {
  logger: Logger;
  metrics: MetricsSink;
  tracer: Tracer;
  health: HealthCheckRegistry;
  diagnostics: DiagnosticsRegistry;
}
```

## Noop par defaut

Le kernel fournit une implementation noop.

Raisons :

- zero vendor obligatoire ;
- cout runtime minimal ;
- tests simples ;
- adoption progressive.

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

L'observability existe dans Core.

Cible :

- extraire les contrats dans `foundry-observability` ;
- garder `createNoopObservability` ;
- faire consommer le package par kernel, auth, business, storage ;
- ajouter adapters optionnels plus tard.
