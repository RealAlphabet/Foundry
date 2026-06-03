import { StorageHttpClient, type FoundryStorageClientOptions } from "./http.js";
import type {
  CompleteUploadRequest,
  CreateUploadRequest,
  CreateUploadResult,
  DownloadResult,
  StorageObject,
  StoragePaginatedResult,
  StoragePaginationRequest
} from "./types.js";

export class FoundryStorageClient {
  private readonly http: StorageHttpClient;

  constructor(options: FoundryStorageClientOptions) {
    this.http = new StorageHttpClient(options);
  }

  setToken(token: string | undefined): void {
    this.http.setToken(token);
  }

  uploads = {
    create: async (input: CreateUploadRequest): Promise<CreateUploadResult> => {
      return this.http.request<CreateUploadResult>("/storage/uploads", {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    complete: async (uploadSessionId: string, input: CompleteUploadRequest = {}): Promise<StorageObject> => {
      return this.http.request<StorageObject>(`/storage/uploads/${encodeURIComponent(uploadSessionId)}/complete`, {
        method: "POST",
        body: JSON.stringify(input)
      });
    },
    uploadBytes: async (upload: CreateUploadResult["upload"], body: BodyInit): Promise<void> => {
      const headers = new Headers(upload.headers);
      await this.http.upload(upload.uploadUrl, body, {
        method: upload.method,
        headers,
        body
      });
    }
  };

  objects = {
    list: async (options: StoragePaginationRequest = {}): Promise<StoragePaginatedResult<StorageObject>> => {
      const response = await this.http.request<{ items: StorageObject[]; nextCursor?: string }>(withQuery("/storage/objects", options));
      return { items: response.items, nextCursor: response.nextCursor };
    },
    download: async (objectId: string): Promise<DownloadResult> => {
      return this.http.request<DownloadResult>(`/storage/objects/${encodeURIComponent(objectId)}/download`);
    },
    delete: async (objectId: string): Promise<StorageObject> => {
      return this.http.request<StorageObject>(`/storage/objects/${encodeURIComponent(objectId)}`, {
        method: "DELETE"
      });
    }
  };
}

export function createStorageClient(options: FoundryStorageClientOptions): FoundryStorageClient {
  return new FoundryStorageClient(options);
}

function withQuery(path: string, query: StoragePaginationRequest): string {
  const params = new URLSearchParams();
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor !== undefined) params.set("cursor", query.cursor);
  const rendered = params.toString();
  return rendered ? `${path}?${rendered}` : path;
}

export * from "./http.js";
export * from "./types.js";
