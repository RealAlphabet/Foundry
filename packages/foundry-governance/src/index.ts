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
  source?: GovernanceExecutableSource;
  parameters?: GovernanceParameterDescriptor[];
  result?: GovernanceResultDescriptor;
}

export interface GovernanceReadModelDescriptor {
  key: string;
  description?: string;
  source?: GovernanceExecutableSource;
  parameters?: GovernanceParameterDescriptor[];
  pagination?: GovernancePaginationDescriptor;
  result?: GovernanceResultDescriptor;
}

export type GovernanceExecutableSource =
  | { type: "repository.read_model"; name: string }
  | { type: "runtime.action"; action: string }
  | { type: "observability.diagnostics"; provider: string }
  | { type: "observability.metric"; name: string }
  | { type: "virtual"; name: string };

export type GovernanceParameterType = "string" | "number" | "boolean" | "datetime" | "subject" | "enum";

export interface GovernanceParameterDescriptor {
  name: string;
  type: GovernanceParameterType;
  required?: boolean;
  enumValues?: string[];
  description?: string;
}

export interface GovernanceResultDescriptor {
  type: "number" | "object" | "list";
  unit?: string;
  fields?: Record<string, GovernanceFieldDescriptor>;
}

export interface GovernancePaginationDescriptor {
  type: "cursor" | "offset";
  defaultLimit?: number;
  maxLimit?: number;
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
  for (const metric of resource.metrics ?? []) {
    validateExecutableDescriptor(resource, "metric", metric);
  }
  for (const readModel of resource.readModels ?? []) {
    validateExecutableDescriptor(resource, "read_model", readModel);
    if (readModel.pagination) {
      validatePagination(resource, readModel.key, readModel.pagination);
    }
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

function validateExecutableDescriptor(
  resource: GovernanceResourceDescriptor,
  kind: "metric" | "read_model",
  descriptor: GovernanceMetricDescriptor | GovernanceReadModelDescriptor
): void {
  if (!descriptor.key) {
    throw new GovernanceRegistryError(
      `Governance ${kind} key is required: ${resource.key}`,
      "governance_executable_key_required"
    );
  }
  if (!descriptor.source) {
    throw new GovernanceRegistryError(
      `Governance ${kind} source is required: ${resource.key}.${descriptor.key}`,
      "governance_executable_source_required"
    );
  }
  validateSource(resource, descriptor.key, descriptor.source);
  validateParameters(resource, descriptor.key, descriptor.parameters ?? []);
}

function validateSource(
  resource: GovernanceResourceDescriptor,
  descriptorKey: string,
  source: GovernanceExecutableSource
): void {
  const value =
    source.type === "repository.read_model"
      ? source.name
      : source.type === "runtime.action"
        ? source.action
        : source.type === "observability.diagnostics"
          ? source.provider
          : source.name;
  if (!value) {
    throw new GovernanceRegistryError(
      `Governance executable source is incomplete: ${resource.key}.${descriptorKey}`,
      "governance_executable_source_invalid"
    );
  }
}

function validateParameters(
  resource: GovernanceResourceDescriptor,
  descriptorKey: string,
  parameters: GovernanceParameterDescriptor[]
): void {
  const names = new Set<string>();
  for (const parameter of parameters) {
    if (!parameter.name) {
      throw new GovernanceRegistryError(
        `Governance executable parameter name is required: ${resource.key}.${descriptorKey}`,
        "governance_parameter_name_required"
      );
    }
    if (names.has(parameter.name)) {
      throw new GovernanceRegistryError(
        `Governance executable parameter is duplicated: ${resource.key}.${descriptorKey}.${parameter.name}`,
        "governance_parameter_duplicate"
      );
    }
    names.add(parameter.name);
    if (parameter.type === "enum" && (!parameter.enumValues || parameter.enumValues.length === 0)) {
      throw new GovernanceRegistryError(
        `Governance enum parameter requires enumValues: ${resource.key}.${descriptorKey}.${parameter.name}`,
        "governance_parameter_enum_values_required"
      );
    }
  }
}

function validatePagination(
  resource: GovernanceResourceDescriptor,
  descriptorKey: string,
  pagination: GovernancePaginationDescriptor
): void {
  if (pagination.defaultLimit !== undefined && !isPositiveSafeInteger(pagination.defaultLimit)) {
    throw new GovernanceRegistryError(
      `Governance pagination defaultLimit is invalid: ${resource.key}.${descriptorKey}`,
      "governance_pagination_invalid"
    );
  }
  if (pagination.maxLimit !== undefined && !isPositiveSafeInteger(pagination.maxLimit)) {
    throw new GovernanceRegistryError(
      `Governance pagination maxLimit is invalid: ${resource.key}.${descriptorKey}`,
      "governance_pagination_invalid"
    );
  }
  if (
    pagination.defaultLimit !== undefined &&
    pagination.maxLimit !== undefined &&
    pagination.defaultLimit > pagination.maxLimit
  ) {
    throw new GovernanceRegistryError(
      `Governance pagination defaultLimit cannot exceed maxLimit: ${resource.key}.${descriptorKey}`,
      "governance_pagination_invalid"
    );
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

function isPositiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}
