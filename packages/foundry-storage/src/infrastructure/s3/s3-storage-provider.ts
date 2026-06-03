import { createHmac, createHash } from "node:crypto";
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

export interface S3StorageProviderOptions {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string;
  forcePathStyle?: boolean;
  sessionToken?: string;
  fetch?: typeof fetch;
}

export class S3StorageProvider implements StorageProvider {
  readonly name = "s3";
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: S3StorageProviderOptions) {
    this.fetchImpl = options.fetch ?? fetch;
  }

  async createUpload(input: StorageProviderCreateUploadInput): Promise<ProviderUpload> {
    const providerKey = `${input.bucketKey}/${input.objectKey}`;
    const headers: Record<string, string> = {};
    if (input.contentType) headers["content-type"] = input.contentType;
    const uploadUrl = this.presign("PUT", providerKey, input.expiresAt, headers);
    return {
      provider: this.name,
      uploadUrl,
      method: "PUT",
      headers: Object.keys(headers).length ? headers : undefined,
      expiresAt: input.expiresAt,
      providerSession: {
        providerKey,
        contentType: input.contentType,
        checksum: input.checksum
      }
    };
  }

  async completeUpload(input: StorageProviderCompleteUploadInput): Promise<ProviderObject> {
    const providerKey = stringFromSession(input.providerSession, "providerKey");
    const headUrl = this.presign("HEAD", providerKey, new Date(Date.now() + 60_000).toISOString());
    const response = await this.fetchImpl(headUrl, { method: "HEAD" });
    if (!response.ok) {
      throw new Error(`S3 object verification failed with status ${response.status}`);
    }
    const contentLength = response.headers.get("content-length");
    const size = contentLength ? Number(contentLength) : input.size;
    if (!Number.isSafeInteger(size) || size === undefined) {
      throw new Error("S3 object size is missing or invalid");
    }
    return {
      provider: this.name,
      providerKey,
      size,
      contentType: response.headers.get("content-type") ?? input.contentType ?? optionalString(input.providerSession.contentType),
      checksum: input.checksum ?? optionalString(input.providerSession.checksum) ?? stripQuotes(response.headers.get("etag"))
    };
  }

  async createDownload(input: StorageProviderCreateDownloadInput): Promise<ProviderDownload> {
    return {
      provider: this.name,
      url: this.presign("GET", input.providerKey, input.expiresAt),
      method: "GET",
      expiresAt: input.expiresAt
    };
  }

  async deleteObject(input: StorageProviderDeleteObjectInput): Promise<void> {
    const url = this.presign("DELETE", input.providerKey, new Date(Date.now() + 60_000).toISOString());
    const response = await this.fetchImpl(url, { method: "DELETE" });
    if (!response.ok && response.status !== 404) {
      throw new Error(`S3 object delete failed with status ${response.status}`);
    }
  }

  async health(): Promise<StorageProviderHealth> {
    const url = this.presign("HEAD", "", new Date(Date.now() + 60_000).toISOString());
    const response = await this.fetchImpl(url, { method: "HEAD" });
    return {
      status: response.ok || response.status === 404 ? "ok" : "degraded",
      details: { status: response.status, bucket: this.options.bucket }
    };
  }

  private presign(method: string, providerKey: string, expiresAt: string, headers: Record<string, string> = {}): string {
    const endpoint = this.endpointFor(providerKey);
    const now = new Date();
    const amzDate = toAmzDate(now);
    const dateStamp = amzDate.slice(0, 8);
    const expires = Math.max(1, Math.min(604800, Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 1000)));
    const host = endpoint.host;
    const normalizedHeaders = lowerCaseHeaders({ ...headers, host });
    const signedHeaders = Object.keys(normalizedHeaders).sort().join(";");
    const credentialScope = `${dateStamp}/${this.options.region}/s3/aws4_request`;
    const query: Record<string, string> = {
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${this.options.accessKeyId}/${credentialScope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": String(expires),
      "X-Amz-SignedHeaders": signedHeaders
    };
    if (this.options.sessionToken) query["X-Amz-Security-Token"] = this.options.sessionToken;

    const canonicalRequest = [
      method,
      endpoint.pathname,
      canonicalQuery(query),
      canonicalHeaders(normalizedHeaders),
      signedHeaders,
      "UNSIGNED-PAYLOAD"
    ].join("\n");
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join("\n");
    const signingKey = s3SigningKey(this.options.secretAccessKey, dateStamp, this.options.region);
    query["X-Amz-Signature"] = hmacHex(signingKey, stringToSign);
    endpoint.search = canonicalQuery(query);
    return endpoint.toString();
  }

  private endpointFor(providerKey: string): URL {
    const encodedKey = providerKey
      .split("/")
      .filter((part) => part.length > 0)
      .map(encodeRfc3986)
      .join("/");
    const endpoint = this.options.endpoint
      ? new URL(this.options.endpoint)
      : new URL(`https://s3.${this.options.region}.amazonaws.com`);
    if (this.options.forcePathStyle || this.options.endpoint) {
      endpoint.pathname = `/${encodeRfc3986(this.options.bucket)}${encodedKey ? `/${encodedKey}` : ""}`;
      return endpoint;
    }
    endpoint.host = `${this.options.bucket}.${endpoint.host}`;
    endpoint.pathname = encodedKey ? `/${encodedKey}` : "/";
    return endpoint;
  }
}

function s3SigningKey(secret: string, dateStamp: string, region: string): Buffer {
  const kDate = hmacBuffer(Buffer.from(`AWS4${secret}`, "utf8"), dateStamp);
  const kRegion = hmacBuffer(kDate, region);
  const kService = hmacBuffer(kRegion, "s3");
  return hmacBuffer(kService, "aws4_request");
}

function hmacBuffer(key: Buffer, value: string): Buffer {
  return createHmac("sha256", key).update(value).digest();
}

function hmacHex(key: Buffer, value: string): string {
  return createHmac("sha256", key).update(value).digest("hex");
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function toAmzDate(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function canonicalHeaders(headers: Record<string, string>): string {
  return Object.entries(headers)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}:${value.trim().replace(/\s+/g, " ")}`)
    .join("\n") + "\n";
}

function canonicalQuery(query: Record<string, string>): string {
  return Object.entries(query)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${encodeRfc3986(key)}=${encodeRfc3986(value)}`)
    .join("&");
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function lowerCaseHeaders(headers: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) result[key.toLowerCase()] = value;
  return result;
}

function stringFromSession(session: Record<string, unknown>, key: string): string {
  const value = session[key];
  if (typeof value !== "string" || !value) throw new Error(`Missing provider session field: ${key}`);
  return value;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function stripQuotes(value: string | null): string | undefined {
  return value?.replace(/^"|"$/g, "");
}
