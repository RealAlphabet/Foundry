import type { FoundryModule, FoundryRuntime } from "foundation-core";
import type { ActionTransactionManager } from "foundation-core";
import type { EventBus } from "foundry-events";
import type { FoundryObservability } from "foundry-observability";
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
import { SQLiteBusinessPersistence, type SQLiteBusinessOptions } from "./infrastructure/sqlite/index.js";

export interface BusinessModuleOptions {
  mountPath?: string;
  repositories?: BusinessRepositories;
  policies?: BusinessPolicyRegistry;
  effects?: CouponEffectProcessorRegistry;
  amountPolicy?: AmountPolicy;
  walletResolver?: WalletResolver;
  priceResolver?: PriceResolver;
  actions?: BusinessActionOptionsMap;
  actionPolicies?: BusinessActionPolicyMap;
  sqlite?: SQLiteBusinessOptions;
  routes?: {
    enabled?: boolean;
  };
}

export interface BusinessModule extends FoundryModule {
  services?: BusinessServices;
  repositories?: BusinessRepositories;
}

export function createBusinessModule(options: BusinessModuleOptions = {}): BusinessModule {
  const module: BusinessModule = {
    name: "foundry-business",
    actions: createBusinessActionDefinitions(options.actions ?? businessActionOptionsFromPolicies(options.actionPolicies)),
    governance: { resources: businessGovernanceResources },
    register(runtime: FoundryRuntime) {
      const events = runtime.services.events as EventBus | undefined;
      if (!events) {
        throw new Error("Foundry Business requires an events service in the Foundry runtime");
      }

      const repositories = instrumentRepositories(
        options.repositories ?? new SQLiteBusinessPersistence(options.sqlite ?? { path: "foundry-business.sqlite" }),
        runtime.observability
      );
      const services = createBusinessServices(repositories, events, {
        policies: options.policies,
        effects: options.effects,
        amountPolicy: options.amountPolicy,
        walletResolver: options.walletResolver,
        priceResolver: options.priceResolver,
        observability: runtime.observability
      });
      module.repositories = repositories;
      module.services = services;

      if (options.routes?.enabled !== false) {
        runtime.mount(
          options.mountPath ?? "/business",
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

function instrumentRepositories<T extends BusinessRepositories>(repositories: T, observability: FoundryObservability): T {
  const instrumented: Record<string, unknown> = {};
  for (const [groupName, group] of Object.entries(repositories)) {
    if (!group || typeof group !== "object") {
      instrumented[groupName] = group;
      continue;
    }

    instrumented[groupName] = new Proxy(group, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (typeof value !== "function" || typeof property !== "string") {
          return value;
        }
        return (...args: unknown[]) => {
          const startedAt = performance.now();
          try {
            const result = value.apply(target, args);
            if (result && typeof result === "object" && "then" in result) {
              return Promise.resolve(result).finally(() => {
                observability.metrics.observe("foundry.repository.query.duration_ms", performance.now() - startedAt, {
                  repository: groupName,
                  method: property
                });
              });
            }
            observability.metrics.observe("foundry.repository.query.duration_ms", performance.now() - startedAt, {
              repository: groupName,
              method: property
            });
            return result;
          } catch (error) {
            observability.metrics.increment("foundry.repository.query.errors", 1, {
              repository: groupName,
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
