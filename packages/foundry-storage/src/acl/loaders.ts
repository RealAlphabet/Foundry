import { AclResourceLoaderRegistry, defineAclResourceLoader, type AclResource } from "foundry-acl";
import type { StorageRepositories } from "../core/repositories.js";
import type { StorageBucket, StorageObject, SubjectReference, UploadSession } from "../core/types.js";

export function createStorageAclResourceLoaders(repositories: StorageRepositories): AclResourceLoaderRegistry {
  return new AclResourceLoaderRegistry([
    defineAclResourceLoader({
      type: "storage.bucket",
      async load(ctx) {
        const bucket = await findBucket(repositories, ctx.ref.id);
        return bucket ? bucketToAclResource(bucket) : null;
      }
    }),
    defineAclResourceLoader({
      type: "storage.object",
      async load(ctx) {
        const object = ctx.ref.id ? await repositories.objects.findById(ctx.ref.id) : null;
        if (!object) return null;
        const bucket = await repositories.buckets.findById(object.bucketId);
        return objectToAclResource(object, bucket ?? undefined);
      }
    }),
    defineAclResourceLoader({
      type: "storage.upload_session",
      async load(ctx) {
        const session = ctx.ref.id ? await repositories.uploadSessions.findById(ctx.ref.id) : null;
        return session ? uploadSessionToAclResource(session) : null;
      }
    })
  ]);
}

function bucketToAclResource(bucket: StorageBucket): AclResource {
  return {
    type: "storage.bucket",
    id: bucket.id,
    owner: bucket.owner ? subjectToAclSubject(bucket.owner) : undefined,
    attributes: {
      kind: "bucket",
      key: bucket.key,
      visibility: bucket.visibility,
      uploadPolicy: bucket.uploadPolicy,
      metadata: bucket.metadata,
      createdAt: bucket.createdAt,
      updatedAt: bucket.updatedAt
    }
  };
}

function objectToAclResource(object: StorageObject, bucket?: StorageBucket): AclResource {
  return {
    type: "storage.object",
    id: object.id,
    owner: subjectToAclSubject(object.owner),
    attributes: {
      kind: "object",
      bucketId: object.bucketId,
      bucketKey: bucket?.key,
      visibility: bucket?.visibility,
      key: object.key,
      size: object.size,
      contentType: object.contentType,
      checksum: object.checksum,
      provider: object.provider,
      metadata: object.metadata,
      createdAt: object.createdAt,
      deletedAt: object.deletedAt
    }
  };
}

function uploadSessionToAclResource(session: UploadSession): AclResource {
  return {
    type: "storage.upload_session",
    id: session.id,
    owner: subjectToAclSubject(session.subject),
    attributes: {
      kind: "upload_session",
      bucketId: session.bucketId,
      objectKey: session.objectKey,
      expectedSize: session.expectedSize,
      expectedContentType: session.expectedContentType,
      expectedChecksum: session.expectedChecksum,
      status: session.status,
      provider: session.provider,
      metadata: session.metadata,
      expiresAt: session.expiresAt,
      createdAt: session.createdAt,
      completedAt: session.completedAt
    }
  };
}

async function findBucket(repositories: StorageRepositories, idOrKey: string | undefined): Promise<StorageBucket | null> {
  if (!idOrKey) return null;
  return (await repositories.buckets.findById(idOrKey)) ?? repositories.buckets.findByKey(idOrKey);
}

function subjectToAclSubject(subject: SubjectReference) {
  return { type: subject.type, id: subject.id };
}
