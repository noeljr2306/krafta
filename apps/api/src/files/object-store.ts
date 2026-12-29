import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import type { StorageEnv } from "../config/env.js";

const TIMEOUT_MS = 30_000;

/** The private bucket. Files leave it only through `signedUrl`. Used by the API and by scripts. */
export class ObjectStore {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(env: StorageEnv) {
    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
      forcePathStyle: true,
      // Not every S3-compatible store supports the newer default checksums.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const command = new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType });
    await this.client.send(command, { abortSignal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  async get(key: string): Promise<Buffer> {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    const { Body } = await this.client.send(command, { abortSignal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!Body) throw new Error("The file store returned no content");
    return Buffer.from(await Body.transformToByteArray());
  }

  /** Succeeds if there is no such file. */
  async delete(key: string): Promise<void> {
    const command = new DeleteObjectCommand({ Bucket: this.bucket, Key: key });
    await this.client.send(command, { abortSignal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  /** Anyone holding the URL can read the file until it expires. */
  async signedUrl(key: string, contentType: string, expiresIn: number): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentType: contentType,
      ResponseCacheControl: "private, no-store",
    });
    return getSignedUrl(this.client, command, { expiresIn });
  }

  close(): void {
    this.client.destroy();
  }
}
