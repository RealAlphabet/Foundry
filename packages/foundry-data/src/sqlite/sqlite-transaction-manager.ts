import type { DataStore, DataTransactionManager } from "../core/types.js";

export interface SQLiteTransactionalStore {
  runInTransaction<T>(work: (store: DataStore) => Promise<T> | T): Promise<T>;
}

export class SQLiteTransactionManager implements DataTransactionManager {
  constructor(private readonly store: SQLiteTransactionalStore) {}

  run<T>(work: (store: DataStore) => Promise<T> | T): Promise<T> {
    return this.store.runInTransaction(work);
  }
}
