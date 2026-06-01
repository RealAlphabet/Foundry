import type { NotificationRepository } from "../repositories/index.js";
import type { Notification } from "../types/index.js";

export class NotificationService {
  constructor(private readonly notifications: NotificationRepository) {}

  enqueue(input: Parameters<NotificationRepository["create"]>[0]): Promise<Notification> {
    return this.notifications.create(input);
  }
}
