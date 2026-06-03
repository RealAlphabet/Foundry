export interface AclSubject {
  type: string;
  id: string;
  attributes?: Record<string, unknown>;
}

export interface AclResource {
  type: string;
  id?: string;
  owner?: AclSubject;
  attributes?: Record<string, unknown>;
}

export interface AclResourceRef {
  type: string;
  id?: string;
}

export interface AclRequestContext {
  method?: string;
  path?: string;
  route?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface AclContext {
  subject: AclSubject;
  action: string;
  resource: AclResource;
  request?: AclRequestContext;
  environment?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  now: Date;
}

export type AclDecision =
  | { allowed: true; reason?: string; metadata?: Record<string, unknown> }
  | { allowed: false; reason: string; publicMessage?: string; metadata?: Record<string, unknown> };

export interface AclRule {
  name: string;
  description?: string;
  evaluate(context: AclContext): Promise<AclDecision> | AclDecision;
}

export interface AclEngine {
  can(context: AclContext): Promise<AclDecision>;
}

export interface AclResourceLoaderContext {
  subject?: AclSubject;
  action: string;
  ref: AclResourceRef;
  request?: AclRequestContext;
  metadata?: Record<string, unknown>;
  now: Date;
}

export interface AclResourceLoader {
  type: string;
  load(context: AclResourceLoaderContext): Promise<AclResource | null> | AclResource | null;
}

export interface AclResourceResolver {
  resolve(context: AclResourceLoaderContext): Promise<AclResource | null>;
}
