import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { Router, raw } from "express";
import type {
  ProviderObject,
  StorageProvider,
  StorageProviderCompleteUploadInput,
  StorageProviderCreateDownloadInput,
  StorageProviderCreateUploadInput,
  StorageProviderDeleteObjectInput,
  StorageProviderHealth
} from "../../core/provider.js";
import type { ProviderDownload, ProviderUpload } from "../../core/types.js";

export interface LocalStorageProviderOptions {
  rootPath: string;
  publicBaseUrl?: string;
  routeBasePath?: string;
  maxUploadBytes?: string;
}

export class LocalStorageProvider implements StorageProvider {
  readonly name = "local";
  private readonly rootPath: string;
  private readonly publicBaseUrl: string;
  private readonly routeBasePath: string;
  private readonly pending = new Map<string, { providerKey: string; contentType?: string; checksum?: string }>();

  constructor(private readonly options: LocalStorageProviderOptions) {
    this.rootPath = resolve(options.rootPath);
    this.publicBaseUrl = options.publicBaseUrl?.replace(/\/$/, "") ?? "";
    this.routeBasePath = options.routeBasePath?.replace(/\/$/, "") ?? "/storage/_local";
  }

  async createUpload(input: StorageProviderCreateUploadInput): Promise<ProviderUpload> {
    const sessionId = randomUUID();
    const providerKey = `${input.bucketKey}/${randomUUID()}/${input.objectKey}`;
    this.assertSafeProviderKey(providerKey);
    this.pending.set(sessionId, {
      providerKey,
      contentType: input.contentType,
      checksum: input.checksum
    });
    return {
      provider: this.name,
      uploadUrl: `${this.publicBaseUrl}${this.routeBasePath}/uploads/${sessionId}`,
      method: "PUT",
      headers: input.contentType ? { "content-type": input.contentType } : undefined,
      expiresAt: input.expiresAt,
      providerSession: { sessionId, providerKey, contentType: input.contentType, checksum: input.checksum }
    };
  }

  async completeUpload(input: StorageProviderCompleteUploadInput): Promise<ProviderObject> {
    const providerKey = stringFromSession(input.providerSession, "providerKey");
    const filePath = this.pathFor(providerKey);
    const stats = await stat(filePath);
    return {
      provider: this.name,
      providerKey,
      size: stats.size,
      contentType: input.contentType ?? optionalString(input.providerSession.contentType),
      checksum: input.checksum ?? optionalString(input.providerSession.checksum)
    };
  }

  async createDownload(input: StorageProviderCreateDownloadInput): Promise<ProviderDownload> {
    this.assertSafeProviderKey(input.providerKey);
    return {
      provider: this.name,
      url: `${this.publicBaseUrl}${this.routeBasePath}/objects/${encodeURIComponent(input.providerKey)}`,
      method: "GET",
      expiresAt: input.expiresAt
    };
  }

  async deleteObject(input: StorageProviderDeleteObjectInput): Promise<void> {
    await unlink(this.pathFor(input.providerKey)).catch((error: unknown) => {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
      throw error;
    });
  }

  async health(): Promise<StorageProviderHealth> {
    await mkdir(this.rootPath, { recursive: true });
    return { status: "ok", details: { rootPath: this.rootPath } };
  }

  createRouter(): Router {
    const router = Router();
    router.put("/uploads/:sessionId", raw({ type: "*/*", limit: this.options.maxUploadBytes ?? "100mb" }), async (req, res, next) => {
      try {
        const pending = this.pending.get(req.params.sessionId);
        if (!pending) {
          res.status(404).json({ error: { code: "storage_upload_session_not_found", message: "Upload session not found" } });
          return;
        }
        const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
        const filePath = this.pathFor(pending.providerKey);
        await mkdir(dirname(filePath), { recursive: true });
        await writeFile(filePath, body);
        this.pending.delete(req.params.sessionId);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    });

    router.get("/objects/:providerKey", async (req, res, next) => {
      try {
        const providerKey = decodeURIComponent(req.params.providerKey);
        res.sendFile(this.pathFor(providerKey));
      } catch (error) {
        next(error);
      }
    });

    return router;
  }

  private pathFor(providerKey: string): string {
    this.assertSafeProviderKey(providerKey);
    const filePath = resolve(join(this.rootPath, providerKey));
    if (!filePath.startsWith(this.rootPath)) {
      throw new Error("Invalid local storage provider key");
    }
    return filePath;
  }

  private assertSafeProviderKey(providerKey: string): void {
    if (!providerKey || providerKey.startsWith("/") || providerKey.includes("\\") || providerKey.split("/").includes("..")) {
      throw new Error("Invalid local storage provider key");
    }
  }
}

function stringFromSession(session: Record<string, unknown>, key: string): string {
  const value = session[key];
  if (typeof value !== "string" || !value) throw new Error(`Missing provider session field: ${key}`);
  return value;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
