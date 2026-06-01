import type { FoundationEvent, NewFoundationEvent, Page } from "../types/index.js";

export interface EventQuery {
  actorId?: string;
  type?: string;
  limit?: number;
  cursor?: string;
}

export interface EventRepository {
  append<TPayload>(event: NewFoundationEvent<TPayload>): Promise<FoundationEvent<TPayload>>;
  list(query?: EventQuery): Promise<Page<FoundationEvent>>;
}
