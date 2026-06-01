import type {
  SecurityAction,
  SecurityContextInput,
  SecurityDecision,
  SecurityFlowInterruption
} from "./security-types.js";
import type {
  CompleteSecurityChallengeInput,
  CompleteSecurityChallengeResult
} from "./security-service.js";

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

  async completeChallenge(
    _input: CompleteSecurityChallengeInput
  ): Promise<CompleteSecurityChallengeResult> {
    return {
      status: "blocked",
      reason: "security_disabled",
      message: "Security challenge completion is not enabled"
    };
  }
}
