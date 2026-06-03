import type { SubjectReference } from "foundry-governance";

export function sameSubject(left: SubjectReference, right: SubjectReference): boolean {
  return left.type === right.type && left.id === right.id;
}

