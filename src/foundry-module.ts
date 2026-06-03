import type { Express, Router } from "express";
import type { ActionRunner } from "./core/actions/index.js";
import type { ActionDefinition } from "./core/actions/index.js";
import type { FoundryObservability } from "./core/observability.js";

export interface FoundryRuntime {
  app: Express;
  mount(path: string, router: Router): void;
  observability: FoundryObservability;
  actions: ActionRunner;
  services: Record<string, unknown>;
  repositories: Record<string, unknown>;
}

export interface FoundryModule {
  name: string;
  version?: string;
  dependencies?: FoundryModuleDependency[];
  data?: FoundryModuleDataDefinition;
  actions?: ActionDefinition[];
  policies?: FoundryModulePolicyDefinition[];
  routes?: FoundryModuleRoutesDefinition;
  observability?: FoundryModuleObservabilityDefinition;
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

export interface FoundryModulePolicyDefinition {
  name: string;
  description?: string;
  configSchema?: unknown;
  factory?: unknown;
}

export interface FoundryModuleRoutesDefinition {
  mountPath?: string;
  enabled?: boolean;
}

export interface FoundryModuleObservabilityDefinition {
  healthChecks?: readonly string[];
  diagnostics?: readonly string[];
  metrics?: readonly string[];
}
