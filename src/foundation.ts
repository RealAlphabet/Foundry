import express, { type Express } from "express";
import type { FoundryModule, FoundryRuntime } from "./foundry-module.js";
import { FoundryModuleRegistry, isRegisterablePolicyRegistry } from "./foundry-module-registry.js";
import {
  ActionPipeline,
  type ActionAclPipelinePort,
  type ActionDefinition,
  type ActionSecurityPort,
  type ActionTransactionManager
} from "./core/actions/index.js";
import { FoundryDataRuntime, type DataStore } from "foundry-data";
import {
  createOutboxDispatcher,
  createOutboxPublisher,
  type EventBus,
  type OutboxDeadLetterRepository,
  type OutboxDispatcher,
  type OutboxRepository
} from "foundry-events";
import { PolicyRegistry, type PolicyEngine } from "foundry-policy";
import { createNoopObservability, type FoundryObservability } from "foundry-observability";
import { GovernanceRegistry } from "foundry-governance";
import { DataActionTransactionManager } from "./data-action-transaction-manager.js";
import { OutboxDispatchWorker } from "./outbox-worker.js";
import { RuntimeLifecycleManager } from "./runtime-lifecycle.js";

export interface FoundryKernelOptions {
  observability?: Partial<FoundryObservability>;
  actions?: {
    definitions?: ActionDefinition[];
    policies?: PolicyEngine;
    acl?: ActionAclPipelinePort;
    security?: ActionSecurityPort;
    transactionManager?: ActionTransactionManager;
  };
  data?: {
    store?: DataStore;
    runtime?: FoundryDataRuntime;
    migrateOnRegister?: boolean;
  };
  events?: {
    bus?: EventBus;
    outbox?: OutboxRepository;
    deadLetter?: OutboxDeadLetterRepository;
    dispatch?: {
      maxAttempts?: number;
      backoffMs?: number;
      maxBackoffMs?: number;
      strategy?: "linear" | "exponential";
    };
    dispatcher?: OutboxDispatcher;
    worker?: {
      enabled?: boolean;
      intervalMs?: number;
      batchSize?: number;
    };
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
  start(): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  close(): void;
}

export function createFoundryKernel(options: FoundryKernelOptions = {}): FoundryKernel {
  const observability = createNoopObservability(options.observability);
  const governance = new GovernanceRegistry();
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
    security: options.actions?.security,
    policies: policyEngine,
    acl: options.actions?.acl,
    transactionManager: options.actions?.transactionManager ?? actionTransactions,
    definitions: options.actions?.definitions
  });
  const app = express();
  app.use(express.json());
  app.get("/health", (_req, res) => res.json({ ok: true }));
  const lifecycle = new RuntimeLifecycleManager();
  const eventBus = options.events?.bus;
  const outboxPublisher = options.events?.outbox ? createOutboxPublisher(options.events.outbox) : undefined;
  const outboxDispatcher =
    options.events?.dispatcher ??
    (options.events?.outbox && eventBus
      ? createOutboxDispatcher(options.events.outbox, eventBus, {
          retry: options.events.dispatch,
          deadLetter: options.events.deadLetter,
          observability: {
            logger: observability.logger,
            metrics: observability.metrics,
            tracer: observability.tracer
          }
        })
      : undefined);

  const runtime: FoundryRuntime = {
    app,
    lifecycle,
    observability,
    governance,
    http: {},
    actions,
    data: dataRuntime,
    services: {
      actions,
      ...(eventBus ? { events: eventBus, eventBus } : {}),
      ...(outboxPublisher ? { outboxPublisher } : {}),
      ...(outboxDispatcher ? { outboxDispatcher } : {})
    },
    repositories: {
      ...(actionTransactions ? { actionTransactions } : {}),
      ...(options.events?.outbox ? { outbox: options.events.outbox } : {})
    },
    mount(path, router) {
      app.use(path, router);
    }
  };
  app.get("/health/details", async (_req, res, next) => {
    try {
      const checks = await observability.health.run();
      const values = Object.values(checks);
      const status = values.some((check) => check.status === "down")
        ? "down"
        : values.some((check) => check.status === "degraded")
          ? "degraded"
          : "ok";
      res.status(status === "down" ? 503 : 200).json({ status, checks });
    } catch (error) {
      next(error);
    }
  });
  app.get("/diagnostics", async (_req, res, next) => {
    try {
      res.json(await observability.diagnostics.collect());
    } catch (error) {
      next(error);
    }
  });
  if (outboxDispatcher && options.events?.worker?.enabled !== false) {
    lifecycle.registerWorker(new OutboxDispatchWorker(
      outboxDispatcher,
      options.events?.worker?.intervalMs ?? 1000 * 10,
      options.events?.worker?.batchSize ?? 100,
      {
        logger: observability.logger,
        metrics: observability.metrics
      }
    ));
  }
  if (options.events?.outbox?.countPending) {
    observability.health.register({
      name: "outbox.pending",
      async check() {
        const pending = await options.events!.outbox!.countPending!();
        return {
          status: pending > 1000 ? "degraded" : "ok",
          details: { pending }
        };
      }
    });
    observability.diagnostics.register({
      name: "outbox",
      async collect() {
        return outboxDispatcher?.diagnostics
          ? { ...(await outboxDispatcher.diagnostics()) }
          : { pending: await options.events!.outbox!.countPending!() };
      }
    });
  }
  const providedDependencies = ["foundation-core", "foundry-policy", "foundry-acl"];
  if (dataRuntime) providedDependencies.push("foundry-data");
  if (eventBus) providedDependencies.push("foundry-events");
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
    start() {
      return lifecycle.start();
    },
    stop() {
      return lifecycle.stop();
    },
    async dispose() {
      await lifecycle.dispose();
      await dataRuntime?.store.close?.();
    },
    close() {
      void dataRuntime?.store.close?.();
    }
  };
}

function isRegisterableAclRuleRegistry(value: unknown): value is { register(rule: unknown): void } {
  return Boolean(value && typeof (value as { register?: unknown }).register === "function");
}

function isRegisterableAclResourceLoaderRegistry(value: unknown): value is { register(loader: unknown): void } {
  return Boolean(value && typeof (value as { register?: unknown }).register === "function");
}
