import type { AuthenticationService, EventBus, FoundryModule, FoundryRuntime } from "foundation-core";
import type { BusinessRepositories } from "./core/repositories.js";
import type { BusinessPolicyRegistry } from "./core/policies.js";
import { createBusinessServices, type BusinessServices } from "./core/services.js";
import { createBusinessRoutes } from "./api/business-routes.js";
import { SQLiteBusinessPersistence, type SQLiteBusinessOptions } from "./infrastructure/sqlite/index.js";

export interface BusinessModuleOptions {
  mountPath?: string;
  repositories?: BusinessRepositories;
  policies?: BusinessPolicyRegistry;
  sqlite?: SQLiteBusinessOptions;
}

export interface BusinessModule extends FoundryModule {
  services?: BusinessServices;
  repositories?: BusinessRepositories;
}

export function createBusinessModule(options: BusinessModuleOptions = {}): BusinessModule {
  const module: BusinessModule = {
    name: "foundry-business",
    register(runtime: FoundryRuntime) {
      const auth = runtime.services.auth as AuthenticationService | undefined;
      const events = runtime.services.events as EventBus | undefined;
      if (!auth || !events) {
        throw new Error("Foundry Business requires Foundry Core auth and events services");
      }

      const repositories = options.repositories ?? new SQLiteBusinessPersistence(options.sqlite ?? { path: "foundry-business.sqlite" });
      const services = createBusinessServices(repositories, events, { policies: options.policies });
      module.repositories = repositories;
      module.services = services;

      runtime.mount(options.mountPath ?? "/business", createBusinessRoutes({ auth, services }));
      runtime.services.business = services;
      runtime.repositories.business = repositories;
    }
  };

  return module;
}
