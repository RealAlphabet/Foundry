import type {
  ActionDefinition,
  ActionAclMode,
  ActionCheck,
  ActionHooks,
  AuthenticationService,
  EventBus,
  FoundryModule,
  FoundryObservability,
  FoundryRuntime
} from "foundation-core";
import type { PolicySet } from "foundry-policy";
import type { RequestHandler } from "express";
import { createStorageAdminRoutes, createStorageRoutes } from "./api/storage-routes.js";
import type { StorageProvider } from "./core/provider.js";
import type { StorageRepositories } from "./core/repositories.js";
import { createStorageServices, type StorageServices } from "./core/services.js";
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
  admin?: {
    enabled?: boolean;
    mountPath?: string;
    authorize?: StorageAdminAuthorize;
  };
  actions?: Partial<Record<StorageActionName, StorageActionOptions>>;
}

export type StorageAdminAuthorize = Parameters<RequestHandler>[0] extends infer TRequest
  ? (req: TRequest) => boolean | Promise<boolean>
  : never;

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
    actions: createStorageActionDefinitions(),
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
      const auth = runtime.services.auth as AuthenticationService | undefined;
      if (!auth) {
        throw new Error("Foundry Storage requires Foundry Core auth service");
      }

      const mountPath = options.mountPath ?? "/storage";
      const provider = options.provider ?? new LocalStorageProvider({
        rootPath: options.local?.rootPath ?? ".foundry-storage",
        publicBaseUrl: options.local?.publicBaseUrl,
        maxUploadBytes: options.local?.maxUploadBytes,
        routeBasePath: `${mountPath}/_local`
      });
      const repositories = instrumentRepositories(
        options.repositories ?? new SQLiteStoragePersistence(options.sqlite ?? { path: "foundry-storage.sqlite" }),
        runtime.observability
      );
      const events = runtime.services.events as EventBus | undefined;
      const services = createStorageServices(repositories, { provider, events });

      registerStorageActions(runtime, repositories, options.actions ?? {});

      module.services = services;
      module.repositories = repositories;
      module.provider = provider;
      runtime.services.storage = services;
      runtime.repositories.storage = repositories;

      if (options.routes?.enabled !== false) {
        runtime.mount(mountPath, createStorageRoutes({ auth, actions: runtime.actions, services }));
        if (hasLocalRouter(provider)) {
          runtime.mount(`${mountPath}/_local`, provider.createRouter());
        }
      }

      if (options.admin?.enabled && options.admin.authorize) {
        runtime.mount(
          options.admin.mountPath ?? `${mountPath}/admin`,
          createStorageAdminRoutes({
            auth,
            actions: runtime.actions,
            services,
            adminAuthorize: adminAuthorizeMiddleware(options.admin.authorize)
          })
        );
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

function adminAuthorizeMiddleware(authorize: StorageAdminAuthorize): RequestHandler {
  return async (req, res, next) => {
    try {
      if (await authorize(req)) {
        next();
        return;
      }
      res.status(403).json({ error: { code: "storage_admin_forbidden", message: "Storage admin access denied" } });
    } catch (error) {
      next(error);
    }
  };
}

function registerStorageActions(
  runtime: FoundryRuntime,
  repositories: StorageRepositories,
  overrides: Partial<Record<StorageActionName, StorageActionOptions>>
): void {
  for (const name of STORAGE_TRANSACTIONAL_ACTIONS) {
    runtime.actions.register({
      name,
      transaction: "required",
      transactionManager: repositories.transactions,
      policies: overrides[name]?.policies,
      acl: overrides[name]?.acl,
      checks: overrides[name]?.checks,
      hooks: overrides[name]?.hooks
    });
  }
  for (const name of STORAGE_READ_ACTIONS) {
    runtime.actions.register({
      name,
      transaction: "none",
      policies: overrides[name]?.policies,
      acl: overrides[name]?.acl,
      checks: overrides[name]?.checks,
      hooks: overrides[name]?.hooks
    });
  }
}

function createStorageActionDefinitions(): ActionDefinition[] {
  return [
    ...STORAGE_TRANSACTIONAL_ACTIONS.map((name) => ({
      name,
      transaction: "required" as const
    })),
    ...STORAGE_READ_ACTIONS.map((name) => ({
      name,
      transaction: "none" as const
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
