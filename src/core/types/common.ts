export type EntityId = string;
export type ISODateString = string;

export interface SubjectReference {
  type: string;
  id: string;
}

export interface Page<T> {
  items: T[];
  nextCursor?: string;
}

export interface RequestContext {
  userAgent?: string;
  ipAddress?: string;
}
