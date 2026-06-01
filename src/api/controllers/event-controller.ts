import type { Request, Response } from "express";
import type { EventRepository } from "../../core/repositories/index.js";

export class EventController {
  constructor(private readonly events: EventRepository) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const page = await this.events.list({
      actorId: typeof req.query.actorId === "string" ? req.query.actorId : req.user!.id,
      type: typeof req.query.type === "string" ? req.query.type : undefined,
      cursor: typeof req.query.cursor === "string" ? req.query.cursor : undefined,
      limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined
    });
    res.json(page);
  };
}
