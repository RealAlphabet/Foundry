export type ObservabilityAttributes = Record<string, string | number | boolean | undefined>;

export interface LogEvent {
  message: string;
  module?: string;
  action?: string;
  attributes?: ObservabilityAttributes;
  error?: unknown;
}

export interface Logger {
  debug(event: LogEvent): void;
  info(event: LogEvent): void;
  warn(event: LogEvent): void;
  error(event: LogEvent): void;
}

export interface MetricsSink {
  increment(name: string, value?: number, tags?: ObservabilityAttributes): void;
  observe(name: string, value: number, tags?: ObservabilityAttributes): void;
  gauge(name: string, value: number, tags?: ObservabilityAttributes): void;
}

export interface Span {
  setAttribute(name: string, value: string | number | boolean | undefined): void;
  end(error?: unknown): void;
}

export interface Tracer {
  startSpan(name: string, attributes?: ObservabilityAttributes): Span;
}

export type HealthStatus = "ok" | "degraded" | "down";

export interface HealthCheckResult {
  status: HealthStatus;
  message?: string;
  details?: Record<string, unknown>;
}

export interface HealthCheck {
  name: string;
  check(): Promise<HealthCheckResult>;
}

export interface HealthCheckRegistry {
  register(check: HealthCheck): void;
  run(): Promise<Record<string, HealthCheckResult>>;
}

export interface DiagnosticsProvider {
  name: string;
  collect(): Promise<Record<string, unknown>>;
}

export interface DiagnosticsRegistry {
  register(provider: DiagnosticsProvider): void;
  collect(): Promise<Record<string, unknown>>;
}

export interface FoundryObservability {
  logger: Logger;
  metrics: MetricsSink;
  tracer: Tracer;
  health: HealthCheckRegistry;
  diagnostics: DiagnosticsRegistry;
}

class NoopLogger implements Logger {
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

class NoopMetrics implements MetricsSink {
  increment(): void {}
  observe(): void {}
  gauge(): void {}
}

class NoopSpan implements Span {
  setAttribute(): void {}
  end(): void {}
}

class NoopTracer implements Tracer {
  startSpan(): Span {
    return new NoopSpan();
  }
}

export class MemoryHealthCheckRegistry implements HealthCheckRegistry {
  private readonly checks = new Map<string, HealthCheck>();

  register(check: HealthCheck): void {
    this.checks.set(check.name, check);
  }

  async run(): Promise<Record<string, HealthCheckResult>> {
    const results: Record<string, HealthCheckResult> = {};
    for (const [name, check] of this.checks) {
      try {
        results[name] = await check.check();
      } catch (error) {
        results[name] = { status: "down", message: error instanceof Error ? error.message : String(error) };
      }
    }
    return results;
  }
}

export class MemoryDiagnosticsRegistry implements DiagnosticsRegistry {
  private readonly providers = new Map<string, DiagnosticsProvider>();

  register(provider: DiagnosticsProvider): void {
    this.providers.set(provider.name, provider);
  }

  async collect(): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {};
    for (const [name, provider] of this.providers) {
      result[name] = await provider.collect();
    }
    return result;
  }
}

export function createNoopObservability(overrides: Partial<FoundryObservability> = {}): FoundryObservability {
  return {
    logger: overrides.logger ?? new NoopLogger(),
    metrics: overrides.metrics ?? new NoopMetrics(),
    tracer: overrides.tracer ?? new NoopTracer(),
    health: overrides.health ?? new MemoryHealthCheckRegistry(),
    diagnostics: overrides.diagnostics ?? new MemoryDiagnosticsRegistry()
  };
}
