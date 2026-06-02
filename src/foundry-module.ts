import type { Express, Router } from "express";
import type { FoundryObservability } from "./core/observability.js";

export interface FoundryRuntime {
  app: Express;
  mount(path: string, router: Router): void;
  observability: FoundryObservability;
  services: Record<string, unknown>;
  repositories: Record<string, unknown>;
}

export interface FoundryModule {
  name: string;
  register(runtime: FoundryRuntime): void | Promise<void>;
}
