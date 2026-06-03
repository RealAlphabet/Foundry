import type { OutboxDispatcher } from "foundry-events";
import type { FoundryRuntimeWorker } from "./foundry-module.js";

export class OutboxDispatchWorker implements FoundryRuntimeWorker {
  readonly name = "foundry.outbox.dispatcher";
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly dispatcher: OutboxDispatcher,
    private readonly intervalMs: number,
    private readonly batchSize: number
  ) {
    assertPositiveSafeInteger(intervalMs, "events.worker.intervalMs");
    assertPositiveSafeInteger(batchSize, "events.worker.batchSize");
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.dispatcher.dispatchPending(this.batchSize);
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
}

function assertPositiveSafeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  return value;
}
