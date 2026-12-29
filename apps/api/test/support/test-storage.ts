import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import type { PrismaClient } from "@prisma/client";

import type { StorageEnv } from "../../src/config/env.js";
import { isLocalHost } from "../../src/database/hosts.js";
import type { ObjectStore } from "../../src/files/object-store.js";

/** The local file store, with a bucket of its own so that tests leave development files alone. */
export const TEST_STORAGE: StorageEnv = {
  S3_ENDPOINT: process.env.TEST_S3_ENDPOINT ?? "http://localhost:9100",
  S3_REGION: "us-east-1",
  S3_BUCKET: "krafta-test",
  S3_ACCESS_KEY_ID: "krafta",
  S3_SECRET_ACCESS_KEY: "krafta-local-secret",
};
const { hostname } = new URL(TEST_STORAGE.S3_ENDPOINT);
if (!isLocalHost(hostname)) throw new Error(`Tests only run against a local file store, not ${hostname}`);

/** Creates the bucket unless it exists. Test files share it, so each deletes only its own files. */
export async function createTestBucket(): Promise<void> {
  const client = new S3Client({
    endpoint: TEST_STORAGE.S3_ENDPOINT,
    region: TEST_STORAGE.S3_REGION,
    credentials: { accessKeyId: TEST_STORAGE.S3_ACCESS_KEY_ID, secretAccessKey: TEST_STORAGE.S3_SECRET_ACCESS_KEY },
    forcePathStyle: true,
  });
  try {
    await client.send(new CreateBucketCommand({ Bucket: TEST_STORAGE.S3_BUCKET }));
  } catch (error) {
    if (!(error instanceof Error && error.name.startsWith("BucketAlready"))) throw error;
  } finally {
    client.destroy();
  }
}

/** Deletes the files that this test file's database refers to. */
export async function deleteTestFiles(prisma: PrismaClient, store: ObjectStore): Promise<void> {
  const rows = await prisma.technician.findMany({ where: { idDocumentKey: { startsWith: "id-documents/" } } });
  await Promise.all(rows.map(({ idDocumentKey }) => store.delete(idDocumentKey ?? "")));
}

export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("test photo")]);
export const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("test image")]);
export const PDF = Buffer.from("%PDF-1.7\ntest document");
