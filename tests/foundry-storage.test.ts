import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ActionPipeline,
  ConflictError,
  createFoundryKernel
} from "../src/index.js";
import { SQLiteDataStore } from "../packages/foundry-data/src/index.js";
import { AclRuleRegistry } from "../packages/foundry-acl/src/index.js";
import {
  createStorageAclResourceLoaders,
  createStorageModule,
  createStandardStorageAclRules,
  createStorageServices,
  LocalStorageProvider,
  SQLiteStoragePersistence,
  type ProviderDownload,
  type ProviderObject,
  type ProviderUpload,
  type StorageProvider,
  type StorageProviderCompleteUploadInput,
  type StorageProviderCreateDownloadInput,
  type StorageProviderCreateUploadInput,
  type StorageProviderDeleteObjectInput,
  type SubjectReference
} from "../packages/foundry-storage/src/index.js";
import { FoundryStorageClient } from "../packages/foundry-storage-client/src/index.js";

const user = (id = "user-1"): SubjectReference => ({ type: "user", id });

class FakeStorageProvider implements StorageProvider {
  readonly name = "fake";
  readonly deleted: string[] = [];
  nextSize = 12;
  nextContentType = "text/plain";
  failComplete = false;

  async createUpload(input: StorageProviderCreateUploadInput): Promise<ProviderUpload> {
    return {
      provider: this.name,
      uploadUrl: `/fake/${input.objectKey}`,
      method: "PUT",
      expiresAt: input.expiresAt,
      providerSession: {
        providerKey: `${input.bucketKey}/${input.objectKey}`,
        contentType: input.contentType,
        checksum: input.checksum
      }
    };
  }

  async completeUpload(input: StorageProviderCompleteUploadInput): Promise<ProviderObject> {
    if (this.failComplete) throw new Error("provider_failed");
    return {
      provider: this.name,
      providerKey: input.providerSession.providerKey as string,
      size: this.nextSize,
      contentType: input.contentType ?? this.nextContentType,
      checksum: input.checksum
    };
  }

  async createDownload(input: StorageProviderCreateDownloadInput): Promise<ProviderDownload> {
    return {
      provider: this.name,
      url: `/fake/download/${input.providerKey}`,
      method: "GET",
      expiresAt: input.expiresAt
    };
  }

  async deleteObject(input: StorageProviderDeleteObjectInput): Promise<void> {
    this.deleted.push(input.providerKey);
  }
}

function setup() {
  const persistence = new SQLiteStoragePersistence({ path: ":memory:" });
  const provider = new FakeStorageProvider();
  const services = createStorageServices(persistence, { provider });
  return { persistence, provider, services };
}

test("storage services create upload sessions and complete objects", async () => {
  const { persistence, provider, services } = setup();
  try {
    await services.buckets.create({
      key: "avatars",
      uploadPolicy: { maxSizeBytes: 100, allowedContentTypes: ["text/plain"] }
    });

    const upload = await services.objects.createUpload(user(), {
      bucketKey: "avatars",
      objectKey: "users/user-1/avatar.txt",
      size: 12,
      contentType: "text/plain",
      metadata: { source: "test" }
    });
    assert.equal(upload.session.status, "pending");
    assert.equal(upload.upload.method, "PUT");

    const object = await services.objects.completeUpload(user(), {
      uploadSessionId: upload.session.id,
      size: 12,
      contentType: "text/plain"
    });
    assert.equal(object.owner.id, "user-1");
    assert.equal(object.key, "users/user-1/avatar.txt");

    const listed = await services.objects.list(user());
    assert.equal(listed.items.length, 1);

    const download = await services.objects.download(user(), object.id);
    assert.equal(download.download.provider, provider.name);
  } finally {
    persistence.close();
  }
});

test("storage complete upload rolls back metadata when provider size mismatches", async () => {
  const { persistence, provider, services } = setup();
  try {
    await services.buckets.create({ key: "media" });
    const upload = await services.objects.createUpload(user(), {
      bucketKey: "media",
      objectKey: "clip.txt",
      size: 10
    });
    provider.nextSize = 9;

    await assert.rejects(
      () => services.objects.completeUpload(user(), { uploadSessionId: upload.session.id }),
      /size does not match/
    );
    assert.equal((await services.objects.list(user())).items.length, 0);
  } finally {
    persistence.close();
  }
});

test("storage action definitions use module transaction manager", async () => {
  const { persistence, services } = setup();
  try {
    const events: string[] = [];
    const actionManager = {
      async run<T>(work: () => Promise<T> | T): Promise<T> {
        events.push("storage:start");
        const result = await persistence.transactions.run(() => work());
        events.push("storage:end");
        return result;
      }
    };
    const pipeline = new ActionPipeline({
      transactionManager: {
        async run(work) {
          events.push("global");
          return work();
        }
      }
    });
    pipeline.register({
      name: "storage.bucket.create",
      transaction: "required",
      transactionManager: actionManager
    });

    const result = await pipeline.run("storage.bucket.create", { subject: { type: "user", id: "admin" } }, () =>
      services.buckets.create({ key: "exports" })
    );
    assert.equal("key" in result && result.key, "exports");
    assert.deepEqual(events, ["storage:start", "storage:end"]);
  } finally {
    persistence.close();
  }
});

test("storage service transaction rolls back duplicate bucket creation", async () => {
  const { persistence, services } = setup();
  try {
    await services.buckets.create({ key: "duplicates" });
    await assert.rejects(() => services.buckets.create({ key: "duplicates" }), ConflictError);
    assert.equal((await services.buckets.list()).length, 1);
  } finally {
    persistence.close();
  }
});

test("storage module instruments provider operations", async () => {
  const points: Array<{ name: string; tags?: Record<string, unknown> }> = [];
  const data = new SQLiteDataStore({ path: ":memory:" });
  const provider = new FakeStorageProvider();
  const kernel = createFoundryKernel({
    data: { store: data },
    observability: {
      metrics: {
        increment(name, _value, tags) {
          points.push({ name, tags });
        },
        observe(name, _value, tags) {
          points.push({ name, tags });
        },
        gauge() {}
      }
    }
  });
  const storage = createStorageModule({
    provider,
    repositories: new SQLiteStoragePersistence({ path: ":memory:" }),
    routes: { enabled: false }
  });
  try {
    await kernel.register(storage);
    await storage.services!.buckets.create({ key: "metrics" });
    const upload = await storage.services!.objects.createUpload(user(), {
      bucketKey: "metrics",
      objectKey: "file.txt",
      size: 12
    });
    await storage.services!.objects.completeUpload(user(), {
      uploadSessionId: upload.session.id,
      size: 12
    });

    assert.ok(points.some((point) => point.name === "foundry.storage.provider.operation"));
    assert.ok(points.some((point) => point.tags?.provider === "fake" && point.tags.method === "createUpload"));
    assert.ok(points.some((point) => point.tags?.provider === "fake" && point.tags.method === "completeUpload"));
  } finally {
    await kernel.dispose();
    storage.repositories?.transactions.close?.();
  }
});

test("storage module requires explicit repositories or runtime data", async () => {
  const kernel = createFoundryKernel();
  const storage = createStorageModule({
    provider: new FakeStorageProvider(),
    routes: { enabled: false }
  });

  await assert.rejects(
    () => kernel.register(storage),
    /Foundry Storage requires runtime data or explicit repositories/
  );
  await kernel.dispose();
});

test("storage module can use runtime data with an explicit provider", async () => {
  const data = new SQLiteDataStore({ path: ":memory:" });
  const kernel = createFoundryKernel({ data: { store: data } });
  const storage = createStorageModule({
    provider: new FakeStorageProvider(),
    routes: { enabled: false }
  });

  try {
    await kernel.register(storage);
    const bucket = await storage.services!.buckets.create({ key: "runtime-data" });
    assert.equal(bucket.key, "runtime-data");
    assert.ok(storage.repositories);
  } finally {
    await kernel.dispose();
  }
});

test("storage module can use explicit SQLite repositories with an explicit provider", async () => {
  const persistence = new SQLiteStoragePersistence({ path: ":memory:" });
  const kernel = createFoundryKernel();
  const storage = createStorageModule({
    provider: new FakeStorageProvider(),
    repositories: persistence,
    routes: { enabled: false }
  });

  try {
    await kernel.register(storage);
    const bucket = await storage.services!.buckets.create({ key: "explicit-sqlite" });
    assert.equal(bucket.key, "explicit-sqlite");
  } finally {
    await kernel.dispose();
    persistence.close();
  }
});

test("storage ACL loaders resolve bucket object and upload session resources", async () => {
  const { persistence, services } = setup();
  try {
    const bucket = await services.buckets.create({
      key: "secure",
      owner: user(),
      uploadPolicy: { maxSizeBytes: 100 }
    });
    const upload = await services.objects.createUpload(user(), {
      bucketId: bucket.id,
      objectKey: "private/file.txt",
      size: 12,
      contentType: "text/plain"
    });
    const object = await services.objects.completeUpload(user(), {
      uploadSessionId: upload.session.id,
      size: 12,
      contentType: "text/plain"
    });
    const loaders = createStorageAclResourceLoaders(persistence);

    const bucketResource = await loaders.resolve({
      action: "storage.object.create_upload",
      ref: { type: "storage.bucket", id: bucket.key },
      now: new Date()
    });
    const objectResource = await loaders.resolve({
      action: "storage.object.delete",
      ref: { type: "storage.object", id: object.id },
      now: new Date()
    });
    const uploadResource = await loaders.resolve({
      action: "storage.object.complete_upload",
      ref: { type: "storage.upload_session", id: upload.session.id },
      now: new Date()
    });

    assert.equal(bucketResource?.owner?.id, "user-1");
    assert.equal(bucketResource?.attributes?.key, "secure");
    assert.equal(objectResource?.owner?.id, "user-1");
    assert.equal(objectResource?.attributes?.bucketId, bucket.id);
    assert.equal(uploadResource?.owner?.id, "user-1");
    assert.equal(uploadResource?.attributes?.status, "completed");
  } finally {
    persistence.close();
  }
});

test("storage ACL loaders can protect storage actions through the action pipeline", async () => {
  const { persistence, services } = setup();
  try {
    await services.buckets.create({ key: "protected" });
    const upload = await services.objects.createUpload(user("owner"), {
      bucketKey: "protected",
      objectKey: "owned.txt",
      size: 12
    });
    const object = await services.objects.completeUpload(user("owner"), {
      uploadSessionId: upload.session.id,
      size: 12
    });
    const acl = new AclRuleRegistry(createStandardStorageAclRules());
    const pipeline = new ActionPipeline({
      acl: {
        engine: acl,
        resources: createStorageAclResourceLoaders(persistence)
      }
    });
    pipeline.register({ name: "storage.object.delete", acl: "required" });

    const result = await pipeline.run(
      "storage.object.delete",
      { subject: { type: "user", id: "intruder" }, target: { type: "storage.object", id: object.id } },
      () => services.objects.delete(user("intruder"), object.id)
    );

    assert.deepEqual(result, {
      status: "blocked",
      reason: "storage_object_delete_forbidden",
      message: "Only the owner can delete this object"
    });
    assert.equal((await services.objects.list(user("owner"))).items.length, 1);
  } finally {
    persistence.close();
  }
});

test("storage standard ACL rules allow public reads and block foreign upload completion", async () => {
  const { persistence, services } = setup();
  try {
    const bucket = await services.buckets.create({ key: "public-assets", visibility: "public" });
    const upload = await services.objects.createUpload(user("owner"), {
      bucketId: bucket.id,
      objectKey: "logo.txt",
      size: 12
    });
    const object = await services.objects.completeUpload(user("owner"), {
      uploadSessionId: upload.session.id,
      size: 12
    });
    const acl = new AclRuleRegistry(createStandardStorageAclRules());
    const loaders = createStorageAclResourceLoaders(persistence);
    const publicObject = await loaders.resolve({
      subject: { type: "user", id: "reader" },
      action: "storage.object.download",
      ref: { type: "storage.object", id: object.id },
      now: new Date()
    });
    const sessionResource = await loaders.resolve({
      subject: { type: "user", id: "intruder" },
      action: "storage.object.complete_upload",
      ref: { type: "storage.upload_session", id: upload.session.id },
      now: new Date()
    });

    assert.equal(publicObject?.attributes?.visibility, "public");
    assert.deepEqual(
      await acl.can({
        subject: { type: "user", id: "reader" },
        action: "storage.object.download",
        resource: publicObject!,
        now: new Date()
      }),
      { allowed: true }
    );
    assert.deepEqual(
      await acl.can({
        subject: { type: "user", id: "intruder" },
        action: "storage.object.complete_upload",
        resource: sessionResource!,
        now: new Date()
      }),
      {
        allowed: false,
        reason: "storage_upload_session_complete_forbidden",
        publicMessage: "Only the upload session owner can complete this upload"
      }
    );
  } finally {
    persistence.close();
  }
});

test("local storage provider blocks path traversal provider keys", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-storage-"));
  try {
    const provider = new LocalStorageProvider({ rootPath: root });
    await assert.rejects(
      () => provider.createDownload({ providerKey: "../secret", expiresAt: new Date(Date.now() + 1000).toISOString() }),
      /Invalid local storage provider key/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("storage client uploads bytes to provider URL and completes session", async () => {
  const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
  const client = new FoundryStorageClient({
    baseUrl: "http://localhost:3000",
    token: "token",
    fetch: (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method, body: init?.body });
      if (String(url).endsWith("/storage/uploads")) {
        return jsonResponse({
          session: { id: "upload-1" },
          upload: { uploadUrl: "/storage/_local/uploads/upload-1", method: "PUT", headers: { "content-type": "text/plain" } }
        });
      }
      if (String(url).includes("/storage/_local/uploads/upload-1")) {
        return emptyResponse();
      }
      if (String(url).endsWith("/storage/uploads/upload-1/complete")) {
        return jsonResponse({ id: "object-1" });
      }
      return jsonResponse({});
    }) as typeof fetch
  });

  const upload = await client.uploads.create({ bucketKey: "avatars", objectKey: "avatar.txt" });
  await client.uploads.uploadBytes(upload.upload, "hello");
  const object = await client.uploads.complete(upload.session.id);

  assert.equal(object.id, "object-1");
  assert.equal(calls[1]!.url, "http://localhost:3000/storage/_local/uploads/upload-1");
  assert.equal(calls[1]!.method, "PUT");
  assert.equal(calls[1]!.body, "hello");
});

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
}

function emptyResponse(): Response {
  return new Response(null, { status: 204 });
}
