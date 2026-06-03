export interface SubjectReference {
  type: string;
  id: string;
}

export type GovernancePrivacyBehavior =
  | "include"
  | "exclude"
  | "delete"
  | "retain"
  | "anonymize"
  | "replace_with_tombstone"
  | "cancel_then_retain"
  | "delete_or_reassign"
  | "manual_review_required";

export interface GovernanceResourceDescriptor {
  key: string;
  module: string;
  displayName?: string;
  source?: GovernanceResourceSource;
  fields?: Record<string, GovernanceFieldDescriptor>;
  mutations?: GovernanceMutationDescriptor[];
  transitions?: GovernanceTransitionDescriptor[];
  privacy?: GovernancePrivacyDescriptor;
  metrics?: GovernanceMetricDescriptor[];
  readModels?: GovernanceReadModelDescriptor[];
}

export type GovernanceResourceSource =
  | { type: "data.entity"; entity: unknown }
  | { type: "repository"; name: string }
  | { type: "virtual"; name?: string };

export interface GovernanceFieldDescriptor {
  read?: boolean;
  update?: boolean;
  pii?: boolean;
  subjectRef?: boolean;
  encrypted?: boolean;
  displayName?: string;
  description?: string;
}

export type GovernanceMutationDescriptor =
  | {
      type: "readonly";
      reason?: string;
    }
  | {
      type: "data.patch";
      allowedFields: string[];
      policy?: string;
      acl?: string;
    }
  | {
      type: "runtime.action";
      action: string;
      policy?: string;
      acl?: string;
    };

export interface GovernanceTransitionDescriptor {
  key: string;
  displayName?: string;
  from?: string[];
  to?: string[];
  mutation: GovernanceMutationDescriptor;
}

export interface GovernancePrivacyDescriptor {
  subjectRefs?: GovernanceSubjectReferenceDescriptor[];
  piiFields?: string[];
  retention?: GovernanceRetentionDescriptor;
}

export interface GovernanceSubjectReferenceDescriptor {
  field: string;
  subjectType?: string;
  onExport: GovernancePrivacyBehavior;
  onAnonymize: GovernancePrivacyBehavior;
  onDelete: GovernancePrivacyBehavior;
}

export interface GovernanceRetentionDescriptor {
  reason: string;
  minimumDays?: number;
}

export interface GovernanceMetricDescriptor {
  key: string;
  description?: string;
  source?: string;
}

export interface GovernanceReadModelDescriptor {
  key: string;
  description?: string;
  source?: string;
}

export interface GovernanceRegistryPort {
  register(resource: GovernanceResourceDescriptor): void;
  list(): GovernanceResourceDescriptor[];
  get(key: string): GovernanceResourceDescriptor | undefined;
}

export class GovernanceRegistry implements GovernanceRegistryPort {
  private readonly resources = new Map<string, GovernanceResourceDescriptor>();

  register(resource: GovernanceResourceDescriptor): void {
    validateGovernanceResource(resource);
    if (this.resources.has(resource.key)) {
      throw new GovernanceRegistryError(`Governance resource already registered: ${resource.key}`, "governance_resource_duplicate");
    }
    this.resources.set(resource.key, resource);
  }

  list(): GovernanceResourceDescriptor[] {
    return [...this.resources.values()];
  }

  get(key: string): GovernanceResourceDescriptor | undefined {
    return this.resources.get(key);
  }
}

export class GovernanceRegistryError extends Error {
  constructor(
    message: string,
    readonly code: string
  ) {
    super(message);
  }
}

export function validateGovernanceResource(resource: GovernanceResourceDescriptor): void {
  if (!resource.key) {
    throw new GovernanceRegistryError("Governance resource key is required", "governance_resource_key_required");
  }
  if (!resource.module) {
    throw new GovernanceRegistryError(`Governance resource module is required: ${resource.key}`, "governance_resource_module_required");
  }

  for (const mutation of resource.mutations ?? []) {
    validateMutation(resource, mutation);
  }
  for (const transition of resource.transitions ?? []) {
    if (!transition.key) {
      throw new GovernanceRegistryError(`Governance transition key is required: ${resource.key}`, "governance_transition_key_required");
    }
    validateMutation(resource, transition.mutation);
  }

  const subjectRefFields = Object.entries(resource.fields ?? {})
    .filter(([, field]) => field.subjectRef)
    .map(([field]) => field);
  if (subjectRefFields.length > 0) {
    const privacyRefs = new Set((resource.privacy?.subjectRefs ?? []).map((ref) => ref.field));
    for (const field of subjectRefFields) {
      if (!privacyRefs.has(field)) {
        throw new GovernanceRegistryError(
          `Governance resource subject field requires privacy declaration: ${resource.key}.${field}`,
          "governance_subject_privacy_required"
        );
      }
    }
  }
}

function validateMutation(resource: GovernanceResourceDescriptor, mutation: GovernanceMutationDescriptor): void {
  if (mutation.type === "data.patch" && mutation.allowedFields.length === 0) {
    throw new GovernanceRegistryError(
      `Governance data.patch mutation requires allowedFields: ${resource.key}`,
      "governance_patch_allowed_fields_required"
    );
  }
  if (mutation.type === "runtime.action" && !mutation.action) {
    throw new GovernanceRegistryError(
      `Governance runtime.action mutation requires action: ${resource.key}`,
      "governance_runtime_action_required"
    );
  }
}
