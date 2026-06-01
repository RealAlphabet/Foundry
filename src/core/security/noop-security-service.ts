import type {
  SecurityAction,
  SecurityContextInput,
  SecurityDecision,
  SecurityFlowInterruption
} from "./security-types.js";

export class NoopSecurityService {
  async evaluate(
    _action: SecurityAction,
    _input: SecurityContextInput = {}
  ): Promise<SecurityDecision> {
    return { effect: "allow" };
  }

  async interruptIfNeeded(
    _action: SecurityAction,
    _input: SecurityContextInput = {}
  ): Promise<SecurityFlowInterruption | null> {
    return null;
  }
}
