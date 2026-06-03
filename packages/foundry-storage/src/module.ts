import type {
  ActionDefinition,
  ActionAclMode,
  ActionCheck,
  ActionHooks,
  FoundryModule,
  FoundryRuntime
} from "foundation-core";
import type { EventBus } from "foundry-events";
import type { FoundryObservability } from "foundry-observability";
import type { PolicySet } from "foundry-policy";
import { createStorageRoutes } from "./api/storage-routes.js";
import type { StorageProvider } from "./core/provider.js";
import type { StorageRepositories } from "./core/repositories.js";
import { createStorageServices, type StorageServices } from "./core/services.js";
import { storageGovernanceResources } from "./governance.js";
import { storageDataEntities } from "./infrastructure/data/entities.js";
import { LocalStorageProvider, type LocalStorageProviderOptions } from "./infrastructure/local/index.js";
import { SQLiteStoragePersistence, type SQLiteStorageOptions } from "./infrastructure/sqlite/index.js";

export interface StorageActionOptions {
  policies?: PolicySet;
  acl?: ActionAclMode;
  checks?: ActionCheck[];
  hooks?: ActionHooks;
}

export interface StorageModuleOptions {
  mountPath?: string;
  repositories?: StorageRepositories;
  provider?: StorageProvider;
  local?: Omit<LocalStorageProviderOptions, "routeBasePath">;
  sqlite?: SQLiteStorageOptions;
  routes?: {
    enabled?: boolean;
  };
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
    policies: [
      {
        name: "storage.upload.max-size",
        description: "Deny uploads above an application-defined size limit."
      },
      {
        name: "storage.bucket.access",
        description: "Authorize bucket/object access before delegating to a future ACL engine."
      }
    ],
    routes: {
      mountPath: options.mountPath ?? "/storage",
      enabled: options.routes?.enabled !== false
    },
    observability: {
      healthChecks: ["foundry-storage.provider"],
      diagnostics: ["foundry-storage"],
      metrics: ["foundry.repository.query.duration_ms", "foundry.repository.query.errors"]
    },
    register(runtime: FoundryRuntime) {
      const mountPath = options.mountPath ?? "/storage";
      const provider = instrumentProvider(options.provider ?? new LocalStorageProvider({
        rootPath: options.local?.rootPath ?? ".foundry-storage",
        publicBaseUrl: options.local?.publicBaseUrl,
        maxUploadBytes: options.local?.maxUploadBytes,
        routeBasePath: `${mountPath}/_local`
      }), runtime.observability);
      const repositories = instrumentRepositories(rawRepositories, runtime.observability);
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
      name,
      transaction: "required" as const,
      transactionManager: repositories.transactions,
      policies: overrides[name]?.policies,
      acl: overrides[name]?.acl,
      checks: overrides[name]?.checks,
      hooks: overrides[name]?.hooks
    })),
    ...STORAGE_READ_ACTIONS.map((name) => ({
      name,
      transaction: "none" as const,
      policies: overrides[name]?.policies,
      acl: overrides[name]?.acl,
      checks: overrides[name]?.checks,
      hooks: overrides[name]?.hooks
    }))
  ];
}

function hasLocalRouter(provider: StorageProvider): provider is StorageProvider & { createRouter(): ReturnType<LocalStorageProvider["createRouter"]> } {
  return "createRouter" in provider && typeof (provider as { createRouter?: unknown }).createRouter === "function";
}

function instrumentRepositories<T extends StorageRepositories>(repositories: T, observability: FoundryObservability): T {
  const instrumented: Record<string, unknown> = {};
  for (const [groupName, group] of Object.entries(repositories)) {
    if (!group || typeof group !== "object") {
      instrumented[groupName] = group;
      continue;
    }

    instrumented[groupName] = new Proxy(group, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (typeof value !== "function" || typeof property !== "string") return value;
        return (...args: unknown[]) => {
          const startedAt = performance.now();
          try {
            const result = value.apply(target, args);
            if (result && typeof result === "object" && "then" in result) {
              return Promise.resolve(result).finally(() => {
                observability.metrics.observe("foundry.repository.query.duration_ms", performance.now() - startedAt, {
                  repository: `storage.${groupName}`,
                  method: property
                });
              });
            }
            observability.metrics.observe("foundry.repository.query.duration_ms", performance.now() - startedAt, {
              repository: `storage.${groupName}`,
              method: property
            });
            return result;
          } catch (error) {
            observability.metrics.increment("foundry.repository.query.errors", 1, {
              repository: `storage.${groupName}`,
              method: property
            });
            throw error;
          }
        };
      }
    });
  }
  return instrumented as T;
}

function instrumentProvider<T extends StorageProvider>(provider: T, observability: FoundryObservability): T {
  const instrumentedMethods = new Set(["createUpload", "completeUpload", "createDownload", "deleteObject"]);
  return new Proxy(provider, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== "function" || typeof property !== "string" || !instrumentedMethods.has(property)) {
        return value;
      }
      return (...args: unknown[]) => {
        const startedAt = performance.now();
        try {
          const result = value.apply(target, args);
          if (result && typeof result === "object" && "then" in result) {
            return Promise.resolve(result)
              .then((resolved) => {
                recordProviderMetrics(observability, provider.name, property, "ok", startedAt);
                return resolved;
              })
              .catch((error) => {
                recordProviderMetrics(observability, provider.name, property, "error", startedAt);
                throw error;
              });
          }
          recordProviderMetrics(observability, provider.name, property, "ok", startedAt);
          return result;
        } catch (error) {
          recordProviderMetrics(observability, provider.name, property, "error", startedAt);
          throw error;
        }
      };
    }
  });
}

function recordProviderMetrics(
  observability: FoundryObservability,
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
