import { DataMigrationError } from "../core/errors.js";
import type { EntityDefinition, EntityFields } from "../core/entity.js";
import type {
  DataMigrationInput,
  ExplicitMigration,
  MigrationPlan,
  MigrationStepPlan
} from "../core/migrations.js";
import { quoteIdentifier } from "./sqlite-identifiers.js";
import { selectDownMigrations, selectUpMigrations } from "./sqlite-migration-helpers.js";
import { SQLiteMigrationContext, type SQLiteMigrationStore } from "./sqlite-migration-context.js";
import {
  columnSql,
  columnsForEntity,
  createIndexSql,
  createTableSql,
  schemaChecksum,
  tableExists,
  type ColumnDefinition
} from "./sqlite-schema.js";

export class SQLiteMigrationRunner {
  constructor(private readonly store: SQLiteMigrationStore) {}

  async migrate(entities: EntityDefinition<string, EntityFields>[]): Promise<MigrationPlan>;
  async migrate(input: DataMigrationInput): Promise<MigrationPlan>;
  async migrate(input: EntityDefinition<string, EntityFields>[] | DataMigrationInput): Promise<MigrationPlan> {
    const normalized = Array.isArray(input) ? { entities: input } : input;
    const direction = normalized.direction ?? "up";
    const dryRun = normalized.dryRun ?? false;

    return this.store.runInTransaction(async () => {
      if (!dryRun) {
        this.acquireMigrationLock();
      }

      try {
        const steps: MigrationStepPlan[] = [];
        if (direction === "up") {
          steps.push(...(await this.applyExplicitMigrations(normalized.migrations ?? [], normalized, dryRun)));
          for (const entity of normalized.entities ?? []) {
            steps.push(this.applyEntitySchema(entity, dryRun));
          }
        } else {
          steps.push(...(await this.rollbackExplicitMigrations(normalized.migrations ?? [], normalized, dryRun)));
        }

        return { dryRun, direction, steps };
      } finally {
        if (!dryRun) {
          this.releaseMigrationLock();
        }
      }
    });
  }

  migrateSync(entities: EntityDefinition<string, EntityFields>[]): MigrationPlan {
    this.store.db.exec("BEGIN IMMEDIATE");
    try {
      this.acquireMigrationLock();
      const steps = entities.map((entity) => this.applyEntitySchema(entity, false));
      this.releaseMigrationLock();
      this.store.db.exec("COMMIT");
      return { dryRun: false, direction: "up", steps };
    } catch (error) {
      this.releaseMigrationLock();
      this.store.db.exec("ROLLBACK");
      throw error;
    }
  }

  ensureMigrationTable(): void {
    this.store.db.exec(`
      CREATE TABLE IF NOT EXISTS foundry_data_migrations (
        id TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'entity',
        status TEXT NOT NULL DEFAULT 'applied',
        applied_at TEXT NOT NULL,
        rolled_back_at TEXT,
        batch INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS foundry_data_migration_lock (
        id TEXT PRIMARY KEY,
        locked_at TEXT NOT NULL
      )
    `);

    this.addMigrationColumnIfMissing("kind", "TEXT NOT NULL DEFAULT 'entity'");
    this.addMigrationColumnIfMissing("status", "TEXT NOT NULL DEFAULT 'applied'");
    this.addMigrationColumnIfMissing("rolled_back_at", "TEXT");
    this.addMigrationColumnIfMissing("batch", "INTEGER NOT NULL DEFAULT 0");
  }

  private addMigrationColumnIfMissing(name: string, definition: string): void {
    const columns = new Set(
      (this.store.db.prepare("PRAGMA table_info(foundry_data_migrations)").all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    );
    if (!columns.has(name)) {
      this.store.db.exec(`ALTER TABLE foundry_data_migrations ADD COLUMN ${quoteIdentifier(name)} ${definition}`);
    }
  }

  private applyEntitySchema(entity: EntityDefinition<string, EntityFields>, dryRun: boolean): MigrationStepPlan {
    const columns = columnsForEntity(entity);
    const checksum = schemaChecksum(entity);
    const migrationId = `entity:${entity.name}`;
    const existing = this.store.db
      .prepare("SELECT checksum, status FROM foundry_data_migrations WHERE id = ?")
      .get(migrationId) as { checksum: string; status: string } | undefined;

    const step: MigrationStepPlan = {
      id: migrationId,
      kind: "entity",
      direction: "up",
      status: existing?.checksum === checksum && existing.status === "applied" ? "skipped" : dryRun ? "planned" : "applied",
      checksum
    };

    if (dryRun) {
      return step;
    }

    if (!tableExists(this.store.db, entity.collection)) {
      this.store.db.exec(createTableSql(entity, columns));
    } else {
      this.addMissingColumns(entity, columns);
    }

    for (const statement of createIndexSql(entity, columns)) {
      this.store.db.exec(statement);
    }

    if (!existing) {
      this.store.db
        .prepare(
          "INSERT INTO foundry_data_migrations (id, checksum, kind, status, applied_at, rolled_back_at, batch) VALUES (?, ?, 'entity', 'applied', ?, NULL, 0)"
        )
        .run(migrationId, checksum, new Date().toISOString());
      return step;
    }

    if (existing.checksum !== checksum || existing.status !== "applied") {
      this.store.db
        .prepare(
          "UPDATE foundry_data_migrations SET checksum = ?, kind = 'entity', status = 'applied', applied_at = ?, rolled_back_at = NULL WHERE id = ?"
        )
        .run(checksum, new Date().toISOString(), migrationId);
    }

    return step;
  }

  private addMissingColumns(entity: EntityDefinition<string, EntityFields>, columns: ColumnDefinition[]): void {
    const existingColumns = new Set(
      (this.store.db
        .prepare(`PRAGMA table_info(${quoteIdentifier(entity.collection)})`)
        .all() as Array<{ name: string }>).map((column) => column.name)
    );

    const rowCount = (this.store.db.prepare(`SELECT COUNT(*) as count FROM ${quoteIdentifier(entity.collection)}`).get() as {
      count: number;
    }).count;

    for (const column of columns) {
      if (existingColumns.has(column.name)) {
        continue;
      }
      if (!column.nullable && column.defaultSql === undefined && rowCount > 0) {
        throw new DataMigrationError("Cannot add a required column without a default to a non-empty table", {
          entity: entity.name,
          column: column.name
        });
      }
      this.store.db.exec(`ALTER TABLE ${quoteIdentifier(entity.collection)} ADD COLUMN ${columnSql(column, false)}`);
    }
  }

  private async applyExplicitMigrations(
    migrations: readonly ExplicitMigration[],
    input: DataMigrationInput,
    dryRun: boolean
  ): Promise<MigrationStepPlan[]> {
    const selected = selectUpMigrations(migrations, input);
    const batch = this.nextMigrationBatch();
    const steps: MigrationStepPlan[] = [];

    for (const migration of selected) {
      const existing = this.findMigrationRecord(migration.id);

      if (existing?.status === "applied") {
        if (existing.checksum !== migration.checksum) {
          throw new DataMigrationError("Applied migration checksum mismatch", {
            id: migration.id,
            storedChecksum: existing.checksum,
            currentChecksum: migration.checksum
          });
        }
        steps.push({
          id: migration.id,
          kind: "explicit",
          direction: "up",
          status: "skipped",
          checksum: migration.checksum
        });
        continue;
      }

      steps.push({
        id: migration.id,
        kind: "explicit",
        direction: "up",
        status: dryRun ? "planned" : "applied",
        checksum: migration.checksum
      });

      if (dryRun) {
        continue;
      }

      await migration.up(new SQLiteMigrationContext(this.store, migration.id, "up"));
      this.recordExplicitMigration(migration, batch);
    }

    return steps;
  }

  private async rollbackExplicitMigrations(
    migrations: readonly ExplicitMigration[],
    input: DataMigrationInput,
    dryRun: boolean
  ): Promise<MigrationStepPlan[]> {
    if (input.steps === undefined && input.target === undefined) {
      throw new DataMigrationError("Down migrations require either 'steps' or 'target'");
    }

    const selected = selectDownMigrations(migrations, this.appliedExplicitMigrationIds(), input);
    const steps: MigrationStepPlan[] = [];

    for (const migration of selected) {
      const existing = this.findMigrationRecord(migration.id);
      if (!existing || existing.status !== "applied") {
        steps.push({
          id: migration.id,
          kind: "explicit",
          direction: "down",
          status: "skipped",
          checksum: migration.checksum
        });
        continue;
      }
      if (existing.checksum !== migration.checksum) {
        throw new DataMigrationError("Cannot roll back a migration with a checksum mismatch", {
          id: migration.id,
          storedChecksum: existing.checksum,
          currentChecksum: migration.checksum
        });
      }

      steps.push({
        id: migration.id,
        kind: "explicit",
        direction: "down",
        status: dryRun ? "planned" : "rolled_back",
        checksum: migration.checksum
      });

      if (dryRun) {
        continue;
      }

      await migration.down(new SQLiteMigrationContext(this.store, migration.id, "down"));
      this.store.db
        .prepare("UPDATE foundry_data_migrations SET status = 'rolled_back', rolled_back_at = ? WHERE id = ?")
        .run(new Date().toISOString(), migration.id);
    }

    return steps;
  }

  private findMigrationRecord(id: string): { checksum: string; status: string } | null {
    const row = this.store.db
      .prepare("SELECT checksum, status FROM foundry_data_migrations WHERE id = ?")
      .get(id) as { checksum: string; status: string } | undefined;
    return row ?? null;
  }

  private appliedExplicitMigrationIds(): Set<string> {
    const rows = this.store.db
      .prepare("SELECT id FROM foundry_data_migrations WHERE kind = 'explicit' AND status = 'applied'")
      .all() as Array<{ id: string }>;
    return new Set(rows.map((row) => row.id));
  }

  private recordExplicitMigration(migration: ExplicitMigration, batch: number): void {
    const existing = this.findMigrationRecord(migration.id);
    if (!existing) {
      this.store.db
        .prepare(
          "INSERT INTO foundry_data_migrations (id, checksum, kind, status, applied_at, rolled_back_at, batch) VALUES (?, ?, 'explicit', 'applied', ?, NULL, ?)"
        )
        .run(migration.id, migration.checksum, new Date().toISOString(), batch);
      return;
    }

    this.store.db
      .prepare(
        "UPDATE foundry_data_migrations SET checksum = ?, kind = 'explicit', status = 'applied', applied_at = ?, rolled_back_at = NULL, batch = ? WHERE id = ?"
      )
      .run(migration.checksum, new Date().toISOString(), batch, migration.id);
  }

  private nextMigrationBatch(): number {
    const row = this.store.db.prepare("SELECT COALESCE(MAX(batch), 0) + 1 as batch FROM foundry_data_migrations").get() as {
      batch: number;
    };
    return row.batch;
  }

  private acquireMigrationLock(): void {
    try {
      this.store.db
        .prepare("INSERT INTO foundry_data_migration_lock (id, locked_at) VALUES ('global', ?)")
        .run(new Date().toISOString());
    } catch (error) {
      throw new DataMigrationError("Migration lock is already held", {
        cause: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private releaseMigrationLock(): void {
    this.store.db.prepare("DELETE FROM foundry_data_migration_lock WHERE id = 'global'").run();
  }
}
