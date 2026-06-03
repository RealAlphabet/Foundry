import type { NextFunction, Request, Response } from "express";
import { requireHttpSubject, type HttpSubjectResolver } from "foundation-core";
import { BusinessError, type BusinessServices } from "../core/services.js";
import type { BusinessPolicyAction, BusinessRoutePolicyTargetValue } from "../core/policies.js";
import type { BusinessRepositories } from "../core/repositories.js";
import type { BusinessPolicySet, SubjectReference } from "../core/types.js";

export interface RequireBusinessPolicyOptions {
  services: BusinessServices;
  repositories: BusinessRepositories;
  policies: BusinessPolicySet;
  action?: BusinessPolicyAction;
  target?: BusinessRoutePolicyTargetValue | ((req: Request) => BusinessRoutePolicyTargetValue);
  subject?: (req: Request) => SubjectReference;
  subjectResolver?: HttpSubjectResolver;
  metadata?: Record<string, unknown> | ((req: Request) => Record<string, unknown>);
}

export function requireBusinessPolicy(options: RequireBusinessPolicyOptions) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const subject = resolveSubject(req, options);
      const target = typeof options.target === "function"
        ? options.target(req)
        : options.target ?? { id: `${req.method} ${req.path}`, key: req.route?.path?.toString() };
      const metadata = typeof options.metadata === "function" ? options.metadata(req) : options.metadata;

      const result = await options.services.policies.evaluate(options.policies, {
        action: options.action ?? "route.access",
        subject,
        target: {
          type: "route",
          value: {
            ...target,
            policies: options.policies,
            metadata
          }
        },
        repositories: options.repositories,
        now: new Date(),
        metadata: {
          route: target,
          request: {
            method: req.method,
            path: req.path
          },
          ...metadata
        }
      });

      if (!result.allowed) {
        await options.repositories.outbox.append({
          type: "business.policy.denied",
          actor: subject,
          payload: {
            action: options.action ?? "route.access",
            targetType: "route",
            targetId: target.id,
            policyName: result.policyName,
            reason: result.reason
          }
        });
        throw new BusinessError(result.publicMessage ?? "Business policy denied", result.reason, 403);
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

function resolveSubject(req: Request, options: RequireBusinessPolicyOptions): SubjectReference {
  if (options.subject) {
    return options.subject(req);
  }
  if (options.subjectResolver) {
    return requireHttpSubject(req, options.subjectResolver).subject;
  }
  throw new BusinessError("Business policy subject resolver is required", "business_policy_subject_resolver_required", 500);
}
