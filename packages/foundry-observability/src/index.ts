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

export interface ConsoleLoggerOptions {
  writer?: (line: string) => void;
  level?: "debug" | "info" | "warn" | "error";
}

const logLevelWeight = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
} as const;

export class ConsoleLogger implements Logger {
  private readonly writer: (line: string) => void;
  private readonly minLevel: keyof typeof logLevelWeight;

  constructor(options: ConsoleLoggerOptions = {}) {
    this.writer = options.writer ?? ((line) => console.log(line));
    this.minLevel = options.level ?? "info";
  }

  debug(event: LogEvent): void {
    this.write("debug", event);
  }

  info(event: LogEvent): void {
    this.write("info", event);
  }

  warn(event: LogEvent): void {
    this.write("warn", event);
  }

  error(event: LogEvent): void {
    this.write("error", event);
  }

  private write(level: keyof typeof logLevelWeight, event: LogEvent): void {
    if (logLevelWeight[level] < logLevelWeight[this.minLevel]) return;
    this.writer(JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      message: event.message,
      module: event.module,
      action: event.action,
      attributes: event.attributes,
      error: serializeError(event.error)
    }));
  }
}

export function createStructuredLogger(options: ConsoleLoggerOptions = {}): Logger {
  return new ConsoleLogger(options);
}

export interface MetricPoint {
  name: string;
  kind: "counter" | "histogram" | "gauge";
  value: number;
  tags?: ObservabilityAttributes;
  observedAt: string;
}

export class MemoryMetricsSink implements MetricsSink {
  private readonly points: MetricPoint[] = [];

  increment(name: string, value = 1, tags?: ObservabilityAttributes): void {
    this.points.push(metricPoint(name, "counter", value, tags));
  }

  observe(name: string, value: number, tags?: ObservabilityAttributes): void {
    this.points.push(metricPoint(name, "histogram", value, tags));
  }

  gauge(name: string, value: number, tags?: ObservabilityAttributes): void {
    this.points.push(metricPoint(name, "gauge", value, tags));
  }

  snapshot(): MetricPoint[] {
    return [...this.points];
  }

  clear(): void {
    this.points.length = 0;
  }
}

export interface PrometheusTextMetricsSink extends MetricsSink {
  text(): string;
  snapshot(): MetricPoint[];
  clear(): void;
}

export function createPrometheusTextMetricsSink(): PrometheusTextMetricsSink {
  const points: MetricPoint[] = [];

  return {
    increment(name, value = 1, tags) {
      points.push(metricPoint(name, "counter", value, tags));
    },
    observe(name, value, tags) {
      points.push(metricPoint(name, "histogram", value, tags));
    },
    gauge(name, value, tags) {
      points.push(metricPoint(name, "gauge", value, tags));
    },
    snapshot() {
      return [...points];
    },
    clear() {
      points.length = 0;
    },
    text() {
      const counters = new Map<string, number>();
      const gauges = new Map<string, number>();
      const histograms = new Map<string, { count: number; sum: number; tags: ObservabilityAttributes | undefined }>();

      for (const point of points) {
        const key = metricKey(point.name, point.tags);
        if (point.kind === "counter") {
          counters.set(key, (counters.get(key) ?? 0) + point.value);
        } else if (point.kind === "gauge") {
          gauges.set(key, point.value);
        } else {
          const existing = histograms.get(key) ?? { count: 0, sum: 0, tags: point.tags };
          existing.count += 1;
          existing.sum += point.value;
          histograms.set(key, existing);
        }
      }

      const lines: string[] = [];
      for (const [key, value] of counters) {
        const parsed = parseMetricKey(key);
        lines.push(`${sanitizeMetricName(parsed.name)}${formatPrometheusLabels(parsed.tags)} ${value}`);
      }
      for (const [key, value] of gauges) {
        const parsed = parseMetricKey(key);
        lines.push(`${sanitizeMetricName(parsed.name)}${formatPrometheusLabels(parsed.tags)} ${value}`);
      }
      for (const [key, value] of histograms) {
        const parsed = parseMetricKey(key);
        const name = sanitizeMetricName(parsed.name);
        const labels = formatPrometheusLabels(parsed.tags);
        lines.push(`${name}_count${labels} ${value.count}`);
        lines.push(`${name}_sum${labels} ${value.sum}`);
      }
      return lines.join("\n");
    }
  };
}

export interface OpenTelemetryLikeSpan {
  setAttribute?(name: string, value: string | number | boolean | undefined): void;
  recordException?(error: unknown): void;
  end(): void;
}

export interface OpenTelemetryLikeTracer {
  startSpan(name: string, options?: { attributes?: ObservabilityAttributes }): OpenTelemetryLikeSpan;
}

export function createOpenTelemetryBridgeTracer(tracer: OpenTelemetryLikeTracer): Tracer {
  return {
    startSpan(name, attributes) {
      const span = tracer.startSpan(name, { attributes });
      return {
        setAttribute(key, value) {
          span.setAttribute?.(key, value);
        },
        end(error) {
          if (error) {
            span.recordException?.(error);
          }
          span.end();
        }
      };
    }
  };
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

export function createProductionObservability(overrides: Partial<FoundryObservability> = {}): FoundryObservability {
  return createNoopObservability({
    logger: overrides.logger ?? createStructuredLogger(),
    metrics: overrides.metrics ?? createPrometheusTextMetricsSink(),
    tracer: overrides.tracer,
    health: overrides.health,
    diagnostics: overrides.diagnostics
  });
}

export interface RepositoryInstrumentationOptions {
  namespace?: string;
  durationMetric?: string;
  errorMetric?: string;
}

export function instrumentRepositoryGroups<T extends object>(
  repositories: T,
  observability: Pick<FoundryObservability, "metrics">,
  options: RepositoryInstrumentationOptions = {}
): T {
  const instrumented: Record<string, unknown> = {};
  for (const [groupName, group] of Object.entries(repositories as Record<string, unknown>)) {
    if (!group || typeof group !== "object") {
      instrumented[groupName] = group;
      continue;
    }

    instrumented[groupName] = instrumentMethods(group as Record<string, unknown>, {
      onSuccess(method, startedAt) {
        observability.metrics.observe(options.durationMetric ?? "foundry.repository.query.duration_ms", performance.now() - startedAt, {
          repository: options.namespace ? `${options.namespace}.${groupName}` : groupName,
          method
        });
      },
      onError(method) {
        observability.metrics.increment(options.errorMetric ?? "foundry.repository.query.errors", 1, {
          repository: options.namespace ? `${options.namespace}.${groupName}` : groupName,
          method
        });
      }
    });
  }
  return instrumented as T;
}

export interface MethodInstrumentationHooks {
  onSuccess(method: string, startedAt: number): void;
  onError(method: string, startedAt: number, error: unknown): void;
  include?(method: string): boolean;
}

export function instrumentMethods<T extends object>(target: T, hooks: MethodInstrumentationHooks): T {
  return new Proxy(target, {
    get(source, property, receiver) {
      const value = Reflect.get(source, property, receiver);
      if (typeof value !== "function" || typeof property !== "string" || hooks.include?.(property) === false) {
        return value;
      }
      return (...args: unknown[]) => {
        const startedAt = performance.now();
        try {
          const result = value.apply(source, args);
          if (result && typeof result === "object" && "then" in result) {
            return Promise.resolve(result)
              .then((resolved) => {
                hooks.onSuccess(property, startedAt);
                return resolved;
              })
              .catch((error) => {
                hooks.onError(property, startedAt, error);
                throw error;
              });
          }
          hooks.onSuccess(property, startedAt);
          return result;
        } catch (error) {
          hooks.onError(property, startedAt, error);
          throw error;
        }
      };
    }
  });
}

function metricPoint(
  name: string,
  kind: MetricPoint["kind"],
  value: number,
  tags?: ObservabilityAttributes
): MetricPoint {
  return {
    name,
    kind,
    value,
    tags,
    observedAt: new Date().toISOString()
  };
}

function serializeError(error: unknown): unknown {
  if (!error) return undefined;
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack
    };
  }
  return error;
}

function metricKey(name: string, tags: ObservabilityAttributes | undefined): string {
  return JSON.stringify({ name, tags: normalizeTags(tags) });
}

function parseMetricKey(key: string): { name: string; tags: ObservabilityAttributes | undefined } {
  return JSON.parse(key) as { name: string; tags: ObservabilityAttributes | undefined };
}

function normalizeTags(tags: ObservabilityAttributes | undefined): ObservabilityAttributes | undefined {
  if (!tags) return undefined;
  return Object.fromEntries(
    Object.entries(tags)
      .filter(([, value]) => value !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
  );
}

function sanitizeMetricName(name: string): string {
  const sanitized = name.replace(/[^a-zA-Z0-9_:]/g, "_");
  return /^[a-zA-Z_:]/.test(sanitized) ? sanitized : `_${sanitized}`;
}

function formatPrometheusLabels(tags: ObservabilityAttributes | undefined): string {
  const entries = Object.entries(tags ?? {}).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return "";
  return `{${entries
    .map(([key, value]) => `${sanitizeMetricName(key)}="${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)
    .join(",")}}`;
}
