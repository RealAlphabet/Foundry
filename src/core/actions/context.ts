import type { ActionContext, ActionName, NormalizedActionContext } from "./action-types.js";

export function normalizeContext(action: ActionName, context: ActionContext): NormalizedActionContext {
  return {
    ...context,
    action,
    metadata: context.metadata ?? {},
    startedAt: new Date()
  };
}

