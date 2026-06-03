import { defineAclRule, type AclRule } from "foundry-acl";

export function createStandardStorageAclRules(): AclRule[] {
  return [
    storageObjectOwnerOnlyDeleteRule(),
    storageObjectOwnerOrPublicReadRule(),
    storageUploadSessionOwnerOnlyCompleteRule()
  ];
}

export function storageObjectOwnerOnlyDeleteRule(): AclRule {
  return defineAclRule({
    name: "storage.object.owner-only-delete",
    description: "Allow storage object deletion only for the resource owner.",
    evaluate(ctx) {
      if (ctx.action !== "storage.object.delete" || ctx.resource.type !== "storage.object") {
        return { allowed: true };
      }
      return isOwner(ctx)
        ? { allowed: true }
        : {
            allowed: false,
            reason: "storage_object_delete_forbidden",
            publicMessage: "Only the owner can delete this object"
          };
    }
  });
}

export function storageObjectOwnerOrPublicReadRule(): AclRule {
  return defineAclRule({
    name: "storage.object.owner-or-public-read",
    description: "Allow storage object reads for the owner or for resources marked as public.",
    evaluate(ctx) {
      if (ctx.action !== "storage.object.download" || ctx.resource.type !== "storage.object") {
        return { allowed: true };
      }
      return isOwner(ctx) || ctx.resource.attributes?.visibility === "public"
        ? { allowed: true }
        : {
            allowed: false,
            reason: "storage_object_read_forbidden",
            publicMessage: "You cannot read this object"
          };
    }
  });
}

export function storageUploadSessionOwnerOnlyCompleteRule(): AclRule {
  return defineAclRule({
    name: "storage.upload-session.owner-only-complete",
    description: "Allow upload session completion only for the subject that created the session.",
    evaluate(ctx) {
      if (ctx.action !== "storage.object.complete_upload" || ctx.resource.type !== "storage.upload_session") {
        return { allowed: true };
      }
      return isOwner(ctx)
        ? { allowed: true }
        : {
            allowed: false,
            reason: "storage_upload_session_complete_forbidden",
            publicMessage: "Only the upload session owner can complete this upload"
          };
    }
  });
}

function isOwner(ctx: Parameters<AclRule["evaluate"]>[0]): boolean {
  return ctx.resource.owner?.type === ctx.subject.type && ctx.resource.owner.id === ctx.subject.id;
}
