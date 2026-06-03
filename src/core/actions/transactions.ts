import type { ActionTransactionManager, ActionTransactionMode } from "./action-types.js";
import { ActionPipelineError } from "./action-errors.js";

export async function executeWithTransaction<T>(
  transaction: ActionTransactionMode,
  transactionManager: ActionTransactionManager | undefined,
  handler: () => Promise<T> | T
): Promise<T> {
  if (transaction === "none") {
    return handler();
  }
  if (!transactionManager) {
    if (transaction === "required") {
      throw new ActionPipelineError(
        "Action requires a transaction manager",
        "action_transaction_required"
      );
    }
    return handler();
  }
  return transactionManager.run(handler);
}
