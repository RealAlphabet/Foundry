import type { DataStore } from "foundry-data";
import type { ActionTransactionManager } from "foundation-core";

export class DataActionTransactionManager implements ActionTransactionManager {
  constructor(private readonly data: DataStore) {}

  run<T>(work: () => Promise<T> | T): Promise<T> {
    return this.data.transaction.run(() => work());
  }
}

