import express, { type Express } from "express";
import type { FoundryModule, FoundryRuntime } from "./foundry-module.js";
import { FoundryModuleRegistry, isRegisterablePolicyRegistry } from "./foundry-module-registry.js";
import {
  ActionPipeline,
  type ActionAclPipelinePort,
  type ActionDefinition,
  type ActionTransactionManager
} from "./core/actions/index.js";
import { FoundryDataRuntime, type DataStore } from "foundry-data";
import { PolicyRegistry, type PolicyEngine } from "foundry-policy";
import { createNoopObservability, type FoundryObservability } from "foundry-observability";

export interface FoundryKernelOptions {
  observability?: Partial<FoundryObservability>;
  actions?: {
    definitions?: ActionDefinition[];
    policies?: PolicyEngine;
    acl?: ActionAclPipelinePort;
    transactionManager?: ActionTransactionManager;
  };
  data?: {
    store?: DataStore;
    runtime?: FoundryDataRuntime;
    migrateOnRegister?: boolean;
  };
}

export interface FoundryKernel {
  app: Express;
  runtime: FoundryRuntime;
  register(module: FoundryModule): Promise<void>;
  modules: FoundryModuleRegistry;
  services: Record<string, unknown>;
  repositories: Record<string, unknown>;
  actions: ActionPipeline;
  observability: FoundryObservability;
  data?: FoundryDataRuntime;
  close(): void;
}

export function createFoundryKernel(options: FoundryKernelOptions = {}): FoundryKernel {
  const observability = createNoopObservability(options.observability);
  const policyEngine = options.actions?.policies ?? new PolicyRegistry();
  const dataRuntime =
    options.data?.runtime ??
    (options.data?.store
      ? new FoundryDataRuntime({
          store: options.data.store,
          migrateOnRegister: options.data?.migrateOnRegister
        })
      : undefined);
  const actionTransactions = dataRuntime ? new DataActionTransactionManager(dataRuntime.store) : undefined;
  const actions = new ActionPipeline({
    observability,
    policies: policyEngine,
    acl: options.actions?.acl,
    transactionManager: options.actions?.transactionManager ?? actionTransactions,
    definitions: options.actions?.definitions
  });
  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => res.json({ ok: true }));

  const runtime: FoundryRuntime = {
    app,
    observability,
    actions,
    data: dataRuntime,
    services: { actions },
    repositories: actionTransactions ? { actionTransactions } : {},
    mount(path, router) {
      app.use(path, router);
    }
  };
  const providedDependencies = ["foundation-core", "foundry-policy", "foundry-acl"];
  if (dataRuntime) providedDependencies.push("foundry-data");
  const modules = new FoundryModuleRegistry({
    runtime,
    policies: isRegisterablePolicyRegistry(policyEngine) ? policyEngine : undefined,
    acl: {
      rules: isRegisterableAclRuleRegistry(options.actions?.acl?.engine) ? options.actions.acl.engine : undefined,
      loaders: isRegisterableAclResourceLoaderRegistry(options.actions?.acl?.resources) ? options.actions.acl.resources : undefined
    },
    providedDependencies
  });
  runtime.modules = modules;

  return {
    app,
    runtime,
    register(module: FoundryModule) {
      return modules.register(module);
    },
    modules,
    services: runtime.services,
    repositories: runtime.repositories,
    actions,
    observability,
    data: dataRuntime,
    close() {
      void dataRuntime?.store.close?.();
    }
  };
}

class DataActionTransactionManager implements ActionTransactionManager {
  constructor(private readonly data: DataStore) {}

  run<T>(work: () => Promise<T> | T): Promise<T> {
    return this.data.transaction.run(() => work());
  }
}

function isRegisterableAclRuleRegistry(value: unknown): value is { register(rule: unknown): void } {
  return Boolean(value && typeof (value as { register?: unknown }).register === "function");
}

function isRegisterableAclResourceLoaderRegistry(value: unknown): value is { register(loader: unknown): void } {
  return Boolean(value && typeof (value as { register?: unknown }).register === "function");
}
