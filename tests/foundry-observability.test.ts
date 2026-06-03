import assert from "node:assert/strict";
import test from "node:test";
import { createNoopObservability } from "foundry-observability";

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
