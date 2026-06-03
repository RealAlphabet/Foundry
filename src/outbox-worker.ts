import type { OutboxDispatcher } from "foundry-events";
import type { FoundryRuntimeWorker } from "./foundry-module.js";

export interface OutboxWorkerObservability {
  logger?: {
    error(event: {
      message: string;
      module?: string;
      action?: string;
      attributes?: Record<string, string | number | boolean | undefined>;
      error?: unknown;
    }): void;
  };
  metrics?: {
    increment(name: string, value?: number, tags?: Record<string, string | number | boolean | undefined>): void;
    observe(name: string, value: number, tags?: Record<string, string | number | boolean | undefined>): void;
  };
}

export class OutboxDispatchWorker implements FoundryRuntimeWorker {
  readonly name = "foundry.outbox.dispatcher";
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly dispatcher: OutboxDispatcher,
    private readonly intervalMs: number,
    private readonly batchSize: number,
    private readonly observability: OutboxWorkerObservability = {}
  ) {
    assertPositiveSafeInteger(intervalMs, "events.worker.intervalMs");
    assertPositiveSafeInteger(batchSize, "events.worker.batchSize");
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.dispatch();
    }, this.intervalMs);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = undefined;
  }

  dispose(): void {
    this.stop();
  }

  private async dispatch(): Promise<void> {
    const started = Date.now();
    try {
      const dispatched = await this.dispatcher.dispatchPending(this.batchSize);
      this.safeMetrics((metrics) => {
        metrics.increment("foundry.outbox.worker.tick", 1, { status: "ok" });
        metrics.observe("foundry.outbox.worker.duration_ms", Date.now() - started, { status: "ok" });
        metrics.observe("foundry.outbox.worker.dispatched", dispatched, { status: "ok" });
      });
    } catch (error) {
      this.safeMetrics((metrics) => {
        metrics.increment("foundry.outbox.worker.tick", 1, { status: "error" });
        metrics.observe("foundry.outbox.worker.duration_ms", Date.now() - started, { status: "error" });
      });
      try {
        this.observability.logger?.error({
          message: "Outbox worker dispatch failed",
          module: "foundation-core",
          action: "foundry.outbox.worker.tick",
          error
        });
      } catch {
        // Observability must not affect worker behavior.
      }
    }
  }

  private safeMetrics(work: (metrics: NonNullable<OutboxWorkerObservability["metrics"]>) => void): void {
    const metrics = this.observability.metrics;
    if (!metrics) return;
    try {
      work(metrics);
    } catch {
      // Observability must not affect worker behavior.
    }
  }
}

function assertPositiveSafeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  return value;
}
