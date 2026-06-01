import type { Express, Router } from "express";

export interface FoundryRuntime {
  app: Express;
  mount(path: string, router: Router): void;
  services: Record<string, unknown>;
  repositories: Record<string, unknown>;
}

export interface FoundryModule {
  name: string;
  register(runtime: FoundryRuntime): void | Promise<void>;
}
