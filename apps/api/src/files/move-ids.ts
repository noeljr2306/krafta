import { createHash } from "node:crypto";

import type { PrismaClient } from "@prisma/client";

import { detectFileType } from "./file-type.js";
import { contentTypeOf, idDocumentKey } from "./id-document-key.js";
import type { ObjectStore } from "./object-store.js";

export interface MoveReport {
  /** Rows with a base64 ID when the run started. */
  found: number;
  /** Rows moved, or in a dry run, rows that would be. */
  moved: number;
  /** Rows left unchanged for someone to check. They name IDs only. */
  exceptions: string[];
  /** Rows left unchanged by an error. Running again retries them. */
  failures: string[];
}

/**
 * Moves base64 ID documents from the database to the private bucket, one row at a time.
 * The column is cleared only after the stored file was read back and matches. Safe to
 * stop and run again: a row is either untouched or finished, and its key is always the same.
 * Without `apply` it only reads the database, and does not contact the file store.
 */
export async function moveIds(
  prisma: PrismaClient,
  store: Pick<ObjectStore, "put" | "get" | "delete">,
  { apply }: { apply: boolean },
): Promise<MoveReport> {
  const rows = await prisma.technician.findMany({
    where: { idDocument: { not: null } },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const report: MoveReport = { found: rows.length, moved: 0, exceptions: [], failures: [] };

  for (const { id } of rows) {
    try {
      const problem = await moveOne(prisma, store, id, apply);
      if (problem) report.exceptions.push(`Technician ${id}: ${problem}`);
      else report.moved += 1;
    } catch (error) {
      // Only the name: a message could repeat part of the document.
      const copy = error instanceof UnfinishedCopy ? `, may have left a copy at ${error.key}` : "";
      const cause = error instanceof UnfinishedCopy ? error.cause : error;
      report.failures.push(`Technician ${id}: ${cause instanceof Error ? cause.name : "unknown error"}${copy}`);
    }
  }
  return report;
}

/**
 * The upload was tried, but the row was not finished. The copy is not deleted here: another copy of this
 * script uses the same key, and may have just finished the row with it. Running again reuses the file.
 */
class UnfinishedCopy extends Error {
  constructor(
    readonly key: string,
    cause: unknown,
  ) {
    super("The ID was not moved", { cause });
  }
}

/** Returns why the row was left alone, or nothing if it was moved. */
async function moveOne(
  prisma: PrismaClient,
  store: Pick<ObjectStore, "put" | "get" | "delete">,
  id: string,
  apply: boolean,
): Promise<string | undefined> {
  const row = await prisma.technician.findUnique({
    where: { id },
    select: { idDocument: true, idDocumentKey: true },
  });
  if (!row || row.idDocument === null) return "changed during the run, nothing left to move";
  if (row.idDocumentKey !== null) return "already has a file in the bucket, base64 ID left unchanged";

  const file = decodeBase64(row.idDocument);
  if (!file) return "not valid base64";
  const extension = detectFileType(file);
  if (!extension) return "not a JPEG, PNG or PDF";
  if (!apply) return undefined;

  const key = idDocumentKey(sha256(`${id}:${sha256(file)}`), extension);
  try {
    return await copyAndSave(prisma, store, id, row.idDocument, file, key);
  } catch (error) {
    throw new UnfinishedCopy(key, error);
  }
}

async function copyAndSave(
  prisma: PrismaClient,
  store: Pick<ObjectStore, "put" | "get" | "delete">,
  id: string,
  idDocument: string,
  file: Buffer,
  key: string,
): Promise<string | undefined> {
  await store.put(key, file, contentTypeOf(key));
  if (sha256(await store.get(key)) !== sha256(file)) {
    return `the stored file at ${key} does not match, base64 ID left unchanged`;
  }

  const saved = await prisma.$transaction(async (tx) => {
    // Conditional, so that an ID uploaded or changed in the meantime is not overwritten.
    const { count } = await tx.technician.updateMany({
      where: { id, idDocumentKey: null, idDocument },
      data: { idDocumentKey: key, idDocumentUploadedAt: new Date(), idDocument: null },
    });
    if (count === 0) return false;
    await tx.auditLog.create({
      data: { action: "technician.id_document_moved", targetType: "Technician", targetId: id },
    });
    return true;
  });
  if (saved) return undefined;

  // Another copy of this script may have finished the row with this same key.
  const current = await prisma.technician.findUnique({ where: { id }, select: { idDocumentKey: true } });
  if (current?.idDocumentKey !== key) await store.delete(key);
  return "changed during the run, left as it is now";
}

/** Accepts a data URL or plain base64. Node ignores invalid characters, so they are checked first. */
function decodeBase64(text: string): Buffer | undefined {
  const base64 = text.replace(/^data:[^,]*;base64,/i, "").replace(/\s+/g, "");
  if (base64.length === 0 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return undefined;
  return Buffer.from(base64, "base64");
}

function sha256(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}
