import type { ActionTransactionManager, FoundryModule, FoundryRuntime, ModuleRoutesOptions } from "foundation-core";
import type { EventBus } from "foundry-events";
import type { OutboxRepository } from "foundry-events";
import { instrumentRepositoryGroups } from "foundry-observability";
import type { BusinessActionOptionsMap, BusinessActionPolicyMap } from "./core/actions.js";
import type { AmountPolicy } from "./core/types.js";
import type { BusinessRepositories, BusinessTransactionManager } from "./core/repositories.js";
import type { BusinessPolicyRegistry } from "./core/policies.js";
import type { CouponEffectProcessorRegistry } from "./core/effects.js";
import type { WalletResolver } from "./core/wallet-resolution.js";
import type { PriceResolver } from "./core/price-resolution.js";
import { businessActionOptionsFromPolicies, createBusinessActionDefinitions } from "./core/actions.js";
import { createBusinessServices, type BusinessServices } from "./core/services.js";
import { createBusinessRoutes } from "./api/business-routes.js";
import { businessGovernanceResources } from "./governance.js";
import { businessDataEntities, createDataBusinessRepositories } from "./infrastructure/data/index.js";
import { SQLiteBusinessPersistence, type SQLiteBusinessOptions } from "./infrastructure/sqlite/index.js";

export interface BusinessModuleOptions {
  repositories?: BusinessRepositories;
  policies?: BusinessPolicyRegistry;
  effects?: CouponEffectProcessorRegistry;
  amountPolicy?: AmountPolicy;
  walletResolver?: WalletResolver;
  priceResolver?: PriceResolver;
  actions?: BusinessActionOptionsMap;
  actionPolicies?: BusinessActionPolicyMap;
  sqlite?: SQLiteBusinessOptions;
  routes?: ModuleRoutesOptions;
  mountPath?: string;
}

export interface BusinessModule extends FoundryModule {
  services?: BusinessServices;
  repositories?: BusinessRepositories;
}

export function createBusinessModule(options: BusinessModuleOptions = {}): BusinessModule {
  const usesRuntimeData = !options.repositories && !options.sqlite;
  const mountPath = options.routes?.mountPath ?? options.mountPath ?? "/business";
  const module: BusinessModule = {
    name: "foundry-business",
    version: "0.1.0",
    dependencies: [
      { name: "foundation-core", required: true },
      ...(usesRuntimeData ? [{ name: "foundry-data", required: true }] : []),
      { name: "foundry-events", required: true }
    ],
    data: usesRuntimeData ? { entities: businessDataEntities } : undefined,
    actions: createBusinessActionDefinitions(options.actions ?? businessActionOptionsFromPolicies(options.actionPolicies)),
    governance: { resources: businessGovernanceResources },
    routes: {
      mountPath,
      enabled: options.routes?.enabled !== false
    },
    observability: {
      healthChecks: ["foundry-business.outbox"],
      diagnostics: ["foundry-business"],
      metrics: ["foundry.repository.query.duration_ms", "foundry.repository.query.errors"]
    },
    register(runtime: FoundryRuntime) {
      const events = runtime.services.events as EventBus | undefined;
      if (!events) {
        throw new Error("Foundry Business requires an events service in the Foundry runtime");
      }

      const repositories = instrumentRepositoryGroups(createBusinessRepositories(options, runtime), runtime.observability);
      const services = createBusinessServices(repositories, events, {
        policies: options.policies,
        effects: options.effects,
        amountPolicy: options.amountPolicy,
        walletResolver: options.walletResolver,
        priceResolver: options.priceResolver,
        observability: runtime.observability,
        outbox: runtime.repositories.outbox as OutboxRepository | undefined
      });
      module.repositories = repositories;
      module.services = services;

      if (options.routes?.enabled !== false) {
        runtime.mount(
          mountPath,
          createBusinessRoutes({
            authGuard: requireHttpAuthGuard(runtime),
            subjectResolver: requireHttpSubjectResolver(runtime),
            services,
            actions: runtime.actions,
            transactionManager: toActionTransactionManager(repositories.transactions)
          })
        );
      }
      runtime.services.business = services;
      runtime.repositories.business = repositories;
      runtime.observability.health.register({
        name: "foundry-business.outbox",
        async check() {
          const pending = await repositories.outbox.countPending();
          return { status: "ok", details: { pending } };
        }
      });
      runtime.observability.diagnostics.register({
        name: "foundry-business",
        async collect() {
          const snapshot = await repositories.readModels.diagnostics();
          return { ...snapshot };
        }
      });
    }
  };

  return module;
}

function createBusinessRepositories(options: BusinessModuleOptions, runtime: FoundryRuntime): BusinessRepositories {
  if (options.repositories) {
    return options.repositories;
  }
  if (options.sqlite) {
    return new SQLiteBusinessPersistence(options.sqlite);
  }
  const store = runtime.data?.store;
  if (!store) {
    throw new Error("Foundry Business requires a FoundryDataRuntime, explicit repositories, or explicit sqlite options");
  }
  return createDataBusinessRepositories(store);
}

function requireHttpAuthGuard(runtime: FoundryRuntime) {
  if (!runtime.http.authGuard) {
    throw new Error("Foundry Business routes require runtime.http.authGuard");
  }
  return runtime.http.authGuard;
}

function requireHttpSubjectResolver(runtime: FoundryRuntime) {
  if (!runtime.http.subjectResolver) {
    throw new Error("Foundry Business routes require runtime.http.subjectResolver");
  }
  return runtime.http.subjectResolver;
}

function toActionTransactionManager(transactions: BusinessTransactionManager): ActionTransactionManager {
  return {
    run: (work) => transactions.run(() => work())
  };
}
