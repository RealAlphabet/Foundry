import type { Database as SQLiteDatabase } from "better-sqlite3";
import type { ActionTransactionManager } from "../../core/actions/index.js";

export class SQLiteActionTransactionManager implements ActionTransactionManager {
  constructor(private readonly db: SQLiteDatabase) {}

  async run<T>(work: () => Promise<T> | T): Promise<T> {
    if (this.db.inTransaction) {
      return work();
    }

    this.db.prepare("BEGIN IMMEDIATE").run();
    try {
      const result = await work();
      this.db.prepare("COMMIT").run();
      return result;
    } catch (error) {
      this.db.prepare("ROLLBACK").run();
      throw error;
    }
  }
}
