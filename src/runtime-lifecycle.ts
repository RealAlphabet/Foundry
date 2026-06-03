import type {
  FoundryRuntimeLifecycle,
  FoundryRuntimeLifecycleState,
  FoundryRuntimeWorker
} from "./foundry-module.js";

export class RuntimeLifecycleManager implements FoundryRuntimeLifecycle {
  private readonly workers: FoundryRuntimeWorker[] = [];
  private started = false;
  private disposed = false;

  registerWorker(worker: FoundryRuntimeWorker): void {
    if (this.disposed) {
      throw new Error("Cannot register a worker after runtime disposal");
    }
    if (this.workers.some((candidate) => candidate.name === worker.name)) {
      throw new Error(`Foundry runtime worker already registered: ${worker.name}`);
    }
    this.workers.push(worker);
  }

  async start(): Promise<void> {
    if (this.disposed) {
      throw new Error("Cannot start a disposed runtime");
    }
    if (this.started) return;
    for (const worker of this.workers) {
      await worker.start?.();
    }
    this.started = true;
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    for (const worker of [...this.workers].reverse()) {
      await worker.stop?.();
    }
    this.started = false;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    await this.stop();
    for (const worker of [...this.workers].reverse()) {
      await worker.dispose?.();
    }
    this.disposed = true;
  }

  state(): FoundryRuntimeLifecycleState {
    return {
      started: this.started,
      disposed: this.disposed,
      workers: this.workers.map((worker) => worker.name)
    };
  }
}
