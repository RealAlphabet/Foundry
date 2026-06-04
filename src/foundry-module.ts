import type { Express, Router } from "express";
import type { ActionRunner } from "./core/actions/index.js";
import type { ActionDefinition } from "./core/actions/index.js";
import type { AclResourceLoader, AclRule } from "foundry-acl";
import type { PolicyDefinition } from "foundry-policy";
import type { DiagnosticsProvider, FoundryObservability, HealthCheck } from "foundry-observability";
import type { DataStore } from "foundry-data";
import type { GovernanceRegistryPort, GovernanceResourceDescriptor } from "foundry-governance";
import type { FoundryHttpRuntime } from "./http/index.js";

export interface FoundryRuntime {
  app: Express;
  mount(path: string, router: Router): void;
  lifecycle: FoundryRuntimeLifecycle;
  observability: FoundryObservability;
  governance: GovernanceRegistryPort;
  http: FoundryHttpRuntime;
  actions: ActionRunner;
  data?: FoundryRuntimeDataPort;
  services: Record<string, unknown>;
  repositories: Record<string, unknown>;
  modules?: FoundryModuleRuntimeRegistry;
}

export interface FoundryModule {
  name: string;
  version?: string;
  dependencies?: FoundryModuleDependency[];
  data?: FoundryModuleDataDefinition;
  actions?: ActionDefinition[];
  policies?: FoundryModulePolicyDeclaration[];
  acl?: FoundryModuleAclDefinition;
  routes?: FoundryModuleRoutesDefinition;
  observability?: FoundryModuleObservabilityDefinition;
  governance?: FoundryModuleGovernanceDefinition;
  workers?: readonly FoundryRuntimeWorker[];
  register(runtime: FoundryRuntime): void | Promise<void>;
}

export interface FoundryModuleDependency {
  name: string;
  required?: boolean;
  version?: string;
}

export interface FoundryModuleDataDefinition {
  entities?: readonly unknown[];
  migrations?: readonly unknown[];
}

export interface FoundryRuntimeDataPort {
  readonly store: DataStore;
  registerModuleData(moduleName: string, data: FoundryModuleDataDefinition): Promise<void> | void;
}

export type FoundryModulePolicyDeclaration = PolicyDefinition | FoundryModulePolicyDescriptor;

export interface FoundryModulePolicyDescriptor {
  name: string;
  description?: string;
  configSchema?: unknown;
  factory?: unknown;
}

export interface FoundryModuleAclDefinition {
  rules?: readonly AclRule[];
  loaders?: readonly AclResourceLoader[];
}

export interface FoundryModuleRoutesDefinition {
  mountPath?: string;
  enabled?: boolean;
}

export interface ModuleRoutesOptions extends FoundryModuleRoutesDefinition {}

export interface FoundryModuleObservabilityDefinition {
  healthChecks?: readonly (string | HealthCheck)[];
  diagnostics?: readonly (string | DiagnosticsProvider)[];
  metrics?: readonly string[];
}

export interface FoundryModuleGovernanceDefinition {
  resources?: readonly GovernanceResourceDescriptor[];
}

export interface FoundryRuntimeLifecycle {
  registerWorker(worker: FoundryRuntimeWorker): void;
  start(): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  state(): FoundryRuntimeLifecycleState;
}

export interface FoundryRuntimeWorker {
  name: string;
  start?(): Promise<void> | void;
  stop?(): Promise<void> | void;
  dispose?(): Promise<void> | void;
}

export interface FoundryRuntimeLifecycleState {
  started: boolean;
  disposed: boolean;
  workers: readonly string[];
}

export interface FoundryModuleRuntimeRegistry {
  has(name: string): boolean;
  list(): FoundryRegisteredModule[];
}

export interface FoundryRegisteredModule {
  name: string;
  version?: string;
}
