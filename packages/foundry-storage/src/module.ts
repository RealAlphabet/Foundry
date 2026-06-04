import type {
  ActionDefinition,
  FoundryModule,
  FoundryRuntime,
  ModuleActionOptions,
  ModuleRoutesOptions
} from "foundation-core";
import { applyModuleActionOptions } from "foundation-core";
import type { EventBus } from "foundry-events";
import { instrumentMethods, instrumentRepositoryGroups, type FoundryObservability } from "foundry-observability";
import { createStorageRoutes } from "./api/storage-routes.js";
import type { StorageProvider } from "./core/provider.js";
import type { StorageRepositories } from "./core/repositories.js";
import { createStorageServices, type StorageServices } from "./core/services.js";
import { storageGovernanceResources } from "./governance.js";
import { storageDataEntities } from "./infrastructure/data/entities.js";
import { LocalStorageProvider, type LocalStorageProviderOptions } from "./infrastructure/local/index.js";
import { SQLiteStoragePersistence, type SQLiteStorageOptions } from "./infrastructure/sqlite/index.js";

export interface StorageActionOptions extends ModuleActionOptions {}

export interface StorageModuleOptions {
  repositories?: StorageRepositories;
  provider?: StorageProvider;
  local?: Omit<LocalStorageProviderOptions, "routeBasePath">;
  sqlite?: SQLiteStorageOptions;
  routes?: ModuleRoutesOptions;
  mountPath?: string;
  actions?: Partial<Record<StorageActionName, StorageActionOptions>>;
}

export type StorageActionName =
  | "storage.bucket.create"
  | "storage.object.create_upload"
  | "storage.object.complete_upload"
  | "storage.object.download"
  | "storage.object.delete"
  | "storage.object.list";

const STORAGE_TRANSACTIONAL_ACTIONS = [
  "storage.bucket.create",
  "storage.object.create_upload",
  "storage.object.complete_upload",
  "storage.object.delete"
] as const satisfies readonly StorageActionName[];

const STORAGE_READ_ACTIONS = [
  "storage.object.download",
  "storage.object.list"
] as const satisfies readonly StorageActionName[];

export interface StorageModule extends FoundryModule {
  services?: StorageServices;
  repositories?: StorageRepositories;
  provider?: StorageProvider;
}

export function createStorageModule(options: StorageModuleOptions = {}): StorageModule {
  const rawRepositories = options.repositories ?? new SQLiteStoragePersistence(options.sqlite ?? { path: "foundry-storage.sqlite" });
  const mountPath = options.routes?.mountPath ?? options.mountPath ?? "/storage";
  const module: StorageModule = {
    name: "foundry-storage",
    version: "0.1.0",
    dependencies: [
      { name: "foundation-core", required: true },
      { name: "foundry-data", required: true }
    ],
    data: {
      entities: storageDataEntities
    },
    governance: { resources: storageGovernanceResources },
    actions: createStorageActionDefinitions(rawRepositories, options.actions ?? {}),
    routes: {
      mountPath,
      enabled: options.routes?.enabled !== false
    },
    observability: {
      healthChecks: ["foundry-storage.provider"],
      diagnostics: ["foundry-storage"],
      metrics: ["foundry.repository.query.duration_ms", "foundry.repository.query.errors"]
    },
    register(runtime: FoundryRuntime) {
      const provider = instrumentStorageProvider(options.provider ?? new LocalStorageProvider({
        rootPath: options.local?.rootPath ?? ".foundry-storage",
        publicBaseUrl: options.local?.publicBaseUrl,
        maxUploadBytes: options.local?.maxUploadBytes,
        routeBasePath: `${mountPath}/_local`
      }), runtime.observability);
      const repositories = instrumentRepositoryGroups(rawRepositories, runtime.observability, { namespace: "storage" });
      const events = runtime.services.events as EventBus | undefined;
      const services = createStorageServices(repositories, { provider, events });

      module.services = services;
      module.repositories = repositories;
      module.provider = provider;
      runtime.services.storage = services;
      runtime.repositories.storage = repositories;

      if (options.routes?.enabled !== false) {
        runtime.mount(mountPath, createStorageRoutes({
          authGuard: requireHttpAuthGuard(runtime),
          subjectResolver: requireHttpSubjectResolver(runtime),
          actions: runtime.actions,
          services
        }));
        if (hasLocalRouter(provider)) {
          runtime.mount(`${mountPath}/_local`, provider.createRouter());
        }
      }

      runtime.observability.health.register({
        name: "foundry-storage.provider",
        async check() {
          if (!provider.health) return { status: "ok", details: { provider: provider.name } };
          return provider.health();
        }
      });
      runtime.observability.diagnostics.register({
        name: "foundry-storage",
        async collect() {
          return { ...(await services.diagnostics.snapshot()) };
        }
      });
    }
  };

  return module;
}

function requireHttpAuthGuard(runtime: FoundryRuntime) {
  if (!runtime.http.authGuard) {
    throw new Error("Foundry Storage routes require runtime.http.authGuard");
  }
  return runtime.http.authGuard;
}

function requireHttpSubjectResolver(runtime: FoundryRuntime) {
  if (!runtime.http.subjectResolver) {
    throw new Error("Foundry Storage routes require runtime.http.subjectResolver");
  }
  return runtime.http.subjectResolver;
}

function createStorageActionDefinitions(
  repositories: StorageRepositories,
  overrides: Partial<Record<StorageActionName, StorageActionOptions>>
): ActionDefinition[] {
  return [
    ...STORAGE_TRANSACTIONAL_ACTIONS.map((name) => ({
      ...applyModuleActionOptions({
        name,
        transaction: "required" as const,
        transactionManager: repositories.transactions
      }, overrides[name])
    })),
    ...STORAGE_READ_ACTIONS.map((name) => ({
      ...applyModuleActionOptions({
        name,
        transaction: "none" as const
      }, overrides[name])
    }))
  ];
}

function hasLocalRouter(provider: StorageProvider): provider is StorageProvider & { createRouter(): ReturnType<LocalStorageProvider["createRouter"]> } {
  return "createRouter" in provider && typeof (provider as { createRouter?: unknown }).createRouter === "function";
}

function instrumentStorageProvider<T extends StorageProvider>(
  provider: T,
  observability: Pick<FoundryObservability, "metrics">
): T {
  const instrumentedMethods = new Set(["createUpload", "completeUpload", "createDownload", "deleteObject"]);
  return instrumentMethods(provider, {
    include(method) {
      return instrumentedMethods.has(method);
    },
    onSuccess(method, startedAt) {
      recordProviderMetrics(observability, provider.name, method, "ok", startedAt);
    },
    onError(method, startedAt) {
      recordProviderMetrics(observability, provider.name, method, "error", startedAt);
    }
  });
}

function recordProviderMetrics(
  observability: Pick<FoundryObservability, "metrics">,
  provider: string,
  method: string,
  status: "ok" | "error",
  startedAt: number
): void {
  try {
    const tags = { provider, method, status };
    observability.metrics.increment("foundry.storage.provider.operation", 1, tags);
    observability.metrics.observe("foundry.storage.provider.duration_ms", performance.now() - startedAt, tags);
  } catch {
    // Observability must not affect storage behavior.
  }
}
