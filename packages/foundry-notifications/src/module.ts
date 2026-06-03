import type { FoundryModule } from "foundation-core";
import type { NotificationRepository } from "./repository.js";
import { NotificationService } from "./service.js";

export interface NotificationsModuleOptions {
  repository: NotificationRepository;
}

export interface NotificationsModuleServices {
  notifications: NotificationService;
}

export interface NotificationsModule extends FoundryModule {
  services?: NotificationsModuleServices;
}

export function createNotificationsModule(options: NotificationsModuleOptions): NotificationsModule {
  const services: NotificationsModuleServices = {
    notifications: new NotificationService(options.repository)
  };

  return {
    name: "foundry-notifications",
    version: "0.1.0",
    services,
    register() {
      // Notifications currently expose services only. Routes/transports are adapters.
    }
  };
}

