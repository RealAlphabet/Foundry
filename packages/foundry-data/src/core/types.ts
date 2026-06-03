import type { EntityDefinition, EntityFields, EntityInput, EntityRecord } from "./entity.js";
import type { DataMigrationInput, MigrationPlan } from "./migrations.js";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface SubjectReference {
  type: string;
  id: string;
}

export type DataAdapterTransactionLevel = "none" | "single-store" | "full";

export interface DataAdapterCapabilities {
  transactions: DataAdapterTransactionLevel;
  uniqueIndexes: boolean;
  json: boolean;
  cursorPagination: boolean;
  migrations: boolean;
  nestedTransactions: boolean;
  renameCollection: boolean;
  addField: boolean;
  renameField: boolean;
  dropField: boolean;
  transformRecords: boolean;
  rawMigrations: boolean;
}

export interface DataStore {
  readonly capabilities: DataAdapterCapabilities;
  repo<TEntity extends EntityDefinition<string, EntityFields>>(
    entity: TEntity
  ): EntityRepository<TEntity>;
  migrate(entities: EntityDefinition<string, EntityFields>[]): Promise<MigrationPlan>;
  migrate(input: DataMigrationInput): Promise<MigrationPlan>;
  transaction: DataTransactionManager;
  close?(): Promise<void> | void;
}

export interface DataTransactionManager {
  run<T>(work: (store: DataStore) => Promise<T> | T): Promise<T>;
}

export type FilterOperator<T> = {
  eq?: T;
  ne?: T;
  in?: T[];
  gt?: T;
  gte?: T;
  lt?: T;
  lte?: T;
  isNull?: boolean;
};

export type QueryWhere<TRecord> = Partial<{
  [K in keyof TRecord]: TRecord[K] | FilterOperator<TRecord[K]>;
}> & Record<string, unknown>;

export interface QueryOrder<TRecord> {
  field: keyof TRecord & string;
  direction?: "asc" | "desc";
}

export interface ListQuery<TRecord> {
  where?: QueryWhere<TRecord>;
  orderBy?: QueryOrder<TRecord>[];
  limit?: number;
  offset?: number;
}

export interface PaginateQuery<TRecord> {
  where?: QueryWhere<TRecord>;
  orderBy?: QueryOrder<TRecord>[];
  limit?: number;
  cursor?: string;
}

export interface PaginatedResult<TRecord> {
  items: TRecord[];
  nextCursor: string | null;
}

export interface EntityRepository<TEntity extends EntityDefinition<string, EntityFields>> {
  create(input: EntityInput<TEntity>): Promise<EntityRecord<TEntity>>;
  findById(id: string): Promise<EntityRecord<TEntity> | null>;
  update(id: string, patch: Partial<EntityInput<TEntity>>): Promise<EntityRecord<TEntity>>;
  delete(id: string): Promise<void>;
  list(query?: ListQuery<EntityRecord<TEntity>>): Promise<EntityRecord<TEntity>[]>;
  paginate(query?: PaginateQuery<EntityRecord<TEntity>>): Promise<PaginatedResult<EntityRecord<TEntity>>>;
  count(where?: QueryWhere<EntityRecord<TEntity>>): Promise<number>;
}

export interface MigrationRecord {
  id: string;
  checksum: string;
  appliedAt: string;
}
