import type { NotificationRepository } from "./repository.js";
import type { Notification } from "./types.js";

export class NotificationService {
  constructor(private readonly notifications: NotificationRepository) {}

  enqueue(input: Parameters<NotificationRepository["create"]>[0]): Promise<Notification> {
    return this.notifications.create(input);
  }
}

