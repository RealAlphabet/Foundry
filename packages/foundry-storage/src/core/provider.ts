import type { ProviderDownload, ProviderUpload } from "./types.js";

export interface StorageProviderCreateUploadInput {
  bucketKey: string;
  objectKey: string;
  size?: number;
  contentType?: string;
  checksum?: string;
  expiresAt: string;
  metadata: Record<string, unknown>;
}

export interface StorageProviderCompleteUploadInput {
  providerSession: Record<string, unknown>;
  size?: number;
  contentType?: string;
  checksum?: string;
}

export interface ProviderObject {
  provider: string;
  providerKey: string;
  size: number;
  contentType?: string;
  checksum?: string;
}

export interface StorageProviderCreateDownloadInput {
  providerKey: string;
  contentType?: string;
  expiresAt: string;
}

export interface StorageProviderDeleteObjectInput {
  providerKey: string;
}

export interface StorageProviderHealth {
  status: "ok" | "degraded" | "down";
  details?: Record<string, unknown>;
}

export interface StorageProvider {
  readonly name: string;
  createUpload(input: StorageProviderCreateUploadInput): Promise<ProviderUpload>;
  completeUpload(input: StorageProviderCompleteUploadInput): Promise<ProviderObject>;
  createDownload(input: StorageProviderCreateDownloadInput): Promise<ProviderDownload>;
  deleteObject(input: StorageProviderDeleteObjectInput): Promise<void>;
  health?(): Promise<StorageProviderHealth>;
}
