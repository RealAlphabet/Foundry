import type { FoundationEvent } from "../../core/types/index.js";

type EventRow = {
  id: string;
  actor_id: string | null;
  type: string;
  payload_json: string;
  created_at: string;
};

export function mapEvent(row: EventRow): FoundationEvent {
  return {
    id: row.id,
    actorId: row.actor_id ?? undefined,
    type: row.type,
    payload: JSON.parse(row.payload_json) as unknown,
    createdAt: row.created_at
  };
}
