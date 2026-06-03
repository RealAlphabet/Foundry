import Database, { type Database as SQLiteDatabase } from "better-sqlite3";
import { SQLiteDataStore } from "foundry-data";
import type { ActionTransactionManager } from "foundation-core";
import type {
  StorageBucketRepository,
  StorageObjectRepository,
  StorageReadModelRepository,
  StorageRepositories,
  StorageTransactionManager,
  UploadSessionRepository
} from "../../core/repositories.js";
import { storageDataEntities } from "../data/entities.js";
import {
  DataStorageBucketRepository,
  DataStorageObjectRepository,
  DataStorageReadModelRepository,
  DataStorageTransactionManager,
  DataUploadSessionRepository
} from "../data/repositories.js";

export interface SQLiteStorageOptions {
  path: string;
}

export class SQLiteStoragePersistence implements StorageRepositories {
  readonly db: SQLiteDatabase;
  readonly data: SQLiteDataStore;
  readonly transactions: StorageTransactionManager & ActionTransactionManager;
  readonly buckets: StorageBucketRepository;
  readonly objects: StorageObjectRepository;
  readonly uploadSessions: UploadSessionRepository;
  readonly readModels: StorageReadModelRepository;

  constructor(options: SQLiteStorageOptions | SQLiteDatabase) {
    this.db = "path" in options ? new Database(options.path) : options;
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.data = new SQLiteDataStore(this.db);
    this.data.migrateSync([...storageDataEntities]);

    this.buckets = new DataStorageBucketRepository(this.data);
    this.objects = new DataStorageObjectRepository(this.data);
    this.uploadSessions = new DataUploadSessionRepository(this.data);
    this.readModels = new DataStorageReadModelRepository(this.data);
    this.transactions = new SQLiteStorageTransactionManager(this.data, () => this);
  }

  close(): void {
    this.db.close();
  }

}

class SQLiteStorageTransactionManager extends DataStorageTransactionManager implements ActionTransactionManager {}
