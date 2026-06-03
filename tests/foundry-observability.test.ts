import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  ConsoleLogger,
  createNoopObservability,
  createOpenTelemetryBridgeTracer,
  createProductionObservability,
  createPrometheusTextMetricsSink,
  createStructuredLogger,
  MemoryMetricsSink
} from "foundry-observability";
import { createFoundryKernel } from "../src/index.js";

test("noop observability provides health and diagnostics registries", async () => {
  const observability = createNoopObservability();

  observability.logger.info({ message: "noop" });
  observability.metrics.increment("metric");
  observability.tracer.startSpan("span").end();

  observability.health.register({
    name: "runtime",
    async check() {
      return { status: "ok", details: { ready: true } };
    }
  });
  observability.diagnostics.register({
    name: "runtime",
    async collect() {
      return { modules: 1 };
    }
  });

  assert.deepEqual(await observability.health.run(), {
    runtime: { status: "ok", details: { ready: true } }
  });
  assert.deepEqual(await observability.diagnostics.collect(), {
    runtime: { modules: 1 }
  });
});

test("console logger writes structured json and memory metrics collect points", () => {
  const lines: string[] = [];
  const logger = new ConsoleLogger({ writer: (line) => lines.push(line), level: "debug" });
  logger.info({ message: "hello", module: "test", attributes: { ready: true } });
  assert.equal(JSON.parse(lines[0]!).message, "hello");
  assert.equal(JSON.parse(lines[0]!).module, "test");

  const metrics = new MemoryMetricsSink();
  metrics.increment("requests", 2, { route: "/health" });
  metrics.observe("latency", 12);
  metrics.gauge("pending", 1);
  assert.deepEqual(metrics.snapshot().map((point) => point.kind), ["counter", "histogram", "gauge"]);
  metrics.clear();
  assert.deepEqual(metrics.snapshot(), []);
});

test("production observability bridges do not require external dependencies", async () => {
  const lines: string[] = [];
  const logger = createStructuredLogger({ writer: (line) => lines.push(line), level: "debug" });
  logger.warn({ message: "structured", module: "test", attributes: { ok: true } });
  assert.equal(JSON.parse(lines[0]!).message, "structured");

  const metrics = createPrometheusTextMetricsSink();
  metrics.increment("foundry.requests", 2, { route: "/health" });
  metrics.increment("foundry.requests", 3, { route: "/health" });
  metrics.observe("foundry.latency_ms", 12, { route: "/health" });
  metrics.gauge("foundry.pending", 4);
  const text = metrics.text();
  assert.match(text, /foundry_requests\{route="\/health"\} 5/);
  assert.match(text, /foundry_latency_ms_count\{route="\/health"\} 1/);
  assert.match(text, /foundry_latency_ms_sum\{route="\/health"\} 12/);
  assert.match(text, /foundry_pending 4/);

  const calls: string[] = [];
  const tracer = createOpenTelemetryBridgeTracer({
    startSpan(name, options) {
      calls.push(`start:${name}:${options?.attributes?.action ?? ""}`);
      return {
        setAttribute(key, value) {
          calls.push(`attr:${key}:${String(value)}`);
        },
        recordException(error) {
          calls.push(`error:${error instanceof Error ? error.message : String(error)}`);
        },
        end() {
          calls.push("end");
        }
      };
    }
  });
  const span = tracer.startSpan("foundry.test", { action: "run" });
  span.setAttribute("ok", true);
  span.end(new Error("boom"));
  assert.deepEqual(calls, ["start:foundry.test:run", "attr:ok:true", "error:boom", "end"]);

  const observability = createProductionObservability({ logger, metrics, tracer });
  observability.health.register({
    name: "prod",
    async check() {
      return { status: "ok" };
    }
  });
  assert.deepEqual(await observability.health.run(), { prod: { status: "ok" } });
});

test("foundry kernel exposes detailed health and diagnostics routes", async () => {
  const observability = createNoopObservability();
  observability.health.register({
    name: "sample",
    async check() {
      return { status: "ok", details: { ready: true } };
    }
  });
  observability.diagnostics.register({
    name: "sample",
    async collect() {
      return { ready: true };
    }
  });
  const kernel = createFoundryKernel({ observability });
  const server = createServer(kernel.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const health = await fetch(`${baseUrl}/health/details`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), {
      status: "ok",
      checks: {
        sample: { status: "ok", details: { ready: true } }
      }
    });

    const diagnostics = await fetch(`${baseUrl}/diagnostics`);
    assert.deepEqual(await diagnostics.json(), { sample: { ready: true } });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await kernel.dispose();
  }
});
