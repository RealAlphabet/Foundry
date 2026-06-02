import { createHash } from "node:crypto";
import type { EntityDefinition, EntityFields } from "./entity.js";
import { FoundryDataError } from "./errors.js";
import type { DataAdapterCapabilities } from "./types.js";

export type MigrationDirection = "up" | "down";
export type MigrationStepKind = "entity" | "explicit";
export type MigrationStepStatus = "planned" | "applied" | "skipped" | "rolled_back";

export interface MigrationStepPlan {
  id: string;
  kind: MigrationStepKind;
  direction: MigrationDirection;
  status: MigrationStepStatus;
  checksum?: string;
}

export interface MigrationPlan {
  dryRun: boolean;
  direction: MigrationDirection;
  steps: MigrationStepPlan[];
}

export interface DataMigrationInput {
  entities?: readonly EntityDefinition<string, EntityFields>[];
  migrations?: readonly ExplicitMigration[];
  direction?: MigrationDirection;
  target?: string;
  steps?: number;
  dryRun?: boolean;
}

export type MigrationTarget = string | EntityDefinition<string, EntityFields>;

export interface FieldMigrationInput {
  target: MigrationTarget;
  field: string;
}

export interface RenameFieldMigrationInput {
  target: MigrationTarget;
  from: string;
  to: string;
  toTarget?: MigrationTarget;
}

export type RecordTransform<TEntity extends EntityDefinition<string, EntityFields>> = (
  record: import("./entity.js").EntityRecord<TEntity>
) => Promise<Partial<import("./entity.js").EntityInput<TEntity>> | null | void> | Partial<import("./entity.js").EntityInput<TEntity>> | null | void;

export interface TransformRecordsOptions {
  batchSize?: number;
}

export interface AdapterRawMigrationContext {
  readonly adapterName: string;
  readonly execution: MigrationExecutionContext;
}

export interface MigrationExecutionContext {
  readonly migrationId: string;
  readonly direction: MigrationDirection;
  readonly adapterName: string;
  readonly capabilities: DataAdapterCapabilities;
}

export interface MigrationContext {
  readonly execution: MigrationExecutionContext;
  renameCollection(from: string, to: string): Promise<void>;
  addField(input: FieldMigrationInput): Promise<void>;
  renameField(input: RenameFieldMigrationInput): Promise<void>;
  dropField(input: FieldMigrationInput): Promise<void>;
  transformRecords<TEntity extends EntityDefinition<string, EntityFields>>(
    entity: TEntity,
    transform: RecordTransform<TEntity>,
    options?: TransformRecordsOptions
  ): Promise<void>;
  raw<TAdapter extends AdapterRawMigrationContext, TResult>(
    adapterName: string,
    work: (adapter: TAdapter) => Promise<TResult> | TResult
  ): Promise<TResult>;
}

export interface ExplicitMigration {
  id: string;
  description?: string;
  checksum: string;
  up(ctx: MigrationContext): Promise<void> | void;
  down(ctx: MigrationContext): Promise<void> | void;
}

export interface ExplicitMigrationDefinition {
  id: string;
  description?: string;
  up(ctx: MigrationContext): Promise<void> | void;
  down(ctx: MigrationContext): Promise<void> | void;
}

export function defineMigration(definition: ExplicitMigrationDefinition): ExplicitMigration {
  return {
    ...definition,
    checksum: checksumMigration(definition)
  };
}

export function defineMigrations<const TMigrations extends readonly ExplicitMigration[]>(
  migrations: TMigrations
): TMigrations {
  const ids = new Set<string>();
  for (const migration of migrations) {
    if (ids.has(migration.id)) {
      throw new FoundryDataError(`Duplicate migration id '${migration.id}'`, "DATA_MIGRATION_DUPLICATE", {
        id: migration.id
      });
    }
    ids.add(migration.id);
  }
  return migrations;
}

export function irreversibleMigration(reason: string): never {
  throw new FoundryDataError(`Irreversible migration: ${reason}`, "DATA_MIGRATION_IRREVERSIBLE", { reason });
}

function checksumMigration(definition: ExplicitMigrationDefinition): string {
  const source = [
    definition.id,
    definition.description ?? "",
    definition.up.toString(),
    definition.down.toString()
  ].join("\n");

  return createHash("sha256").update(source).digest("hex");
}
