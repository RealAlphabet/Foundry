import type { EntityDefinition, EntityFields } from "./entity.js";
import type { ExplicitMigration, MigrationPlan } from "./migrations.js";
import type { DataStore } from "./types.js";

export interface FoundryDataModuleDefinition {
  entities?: readonly EntityDefinition<string, EntityFields>[];
  migrations?: readonly ExplicitMigration[];
}

export interface FoundryDataRuntimeOptions {
  store: DataStore;
  migrateOnRegister?: boolean;
}

export interface RegisteredDataModule {
  name: string;
  entities: readonly EntityDefinition<string, EntityFields>[];
  migrations: readonly ExplicitMigration[];
  lastMigrationPlan?: MigrationPlan;
}

export class FoundryDataRuntime {
  private readonly modules = new Map<string, RegisteredDataModule>();
  private readonly migrateOnRegister: boolean;

  constructor(private readonly options: FoundryDataRuntimeOptions) {
    this.migrateOnRegister = options.migrateOnRegister ?? true;
  }

  get store(): DataStore {
    return this.options.store;
  }

  listModules(): RegisteredDataModule[] {
    return [...this.modules.values()];
  }

  async registerModuleData(moduleName: string, definition: FoundryDataModuleDefinition): Promise<void> {
    if (this.modules.has(moduleName)) {
      throw new FoundryDataRuntimeError(`Data module already registered: ${moduleName}`, "data_module_already_registered");
    }

    const entities = [...(definition.entities ?? [])];
    const migrations = [...(definition.migrations ?? [])];
    const registered: RegisteredDataModule = { name: moduleName, entities, migrations };
    this.modules.set(moduleName, registered);

    if (this.migrateOnRegister && (entities.length > 0 || migrations.length > 0)) {
      registered.lastMigrationPlan = await this.options.store.migrate({ entities, migrations });
    }
  }
}

export class FoundryDataRuntimeError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}
