import { randomUUID } from "node:crypto";

import { Injectable, Logger } from "@nestjs/common";
import type { Technician } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { detectFileType } from "../files/file-type.js";
import { contentTypeOf, idDocumentKey } from "../files/id-document-key.js";
import { ObjectStore } from "../files/object-store.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { ProfilesService, SUBMITTABLE } from "./profiles.service.js";
import type { OwnProfile } from "./technicians.dto.js";

type Current = Pick<Technician, "applicationStatus" | "idDocumentKey">;

/** Uploading a professional's own ID document. */
@Injectable()
export class IdDocumentsService {
  private readonly logger = new Logger(IdDocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly store: ObjectStore,
    private readonly profiles: ProfilesService,
  ) {}

  /**
   * Only before submitting, so that the file an admin has looked at is the one they approve.
   * The new file is stored before the old one is deleted, so a failure never loses the only copy.
   */
  async upload(userId: string, file: Buffer | undefined): Promise<OwnProfile> {
    const extension = file && detectFileType(file);
    if (!extension) {
      const message = file ? "file must be a JPEG, PNG or PDF" : "file is required";
      throw new ApiException("VALIDATION_FAILED", "Some fields are invalid", { fields: { file: [message] } });
    }
    const { id, status } = await this.profiles.get(userId);
    if (!SUBMITTABLE.includes(status)) throw notReplaceable();

    const key = idDocumentKey(randomUUID(), extension);
    try {
      await this.store.put(key, file, contentTypeOf(key));
    } catch (error) {
      this.logger.error({ key, err: error }, "Could not store an ID document");
      // The store may have saved it although its answer was lost.
      await this.discard(key);
      throw new ApiException("SERVICE_UNAVAILABLE", "The file could not be stored. Try again later");
    }

    const { saved, unused } = await this.replaceKey(id, key);
    if (unused) await this.discard(unused);
    if (!saved) throw notReplaceable();
    return this.profiles.get(userId);
  }

  /** Returns the key that nothing refers to any more: the old one, or the new one if it was refused. */
  private async replaceKey(id: string, key: string): Promise<{ saved: boolean; unused: string | null }> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Locked, so that parallel uploads each see, and delete, the one before.
        const [current] = await tx.$queryRaw<Current[]>`
          SELECT "applicationStatus", "idDocumentKey" FROM "Technician" WHERE id = ${id} FOR UPDATE`;
        if (!current || !SUBMITTABLE.includes(current.applicationStatus)) return { saved: false, unused: key };
        // The base64 column can still hold an ID from the old app, which this one replaces.
        await tx.technician.update({
          where: { id },
          data: { idDocumentKey: key, idDocumentUploadedAt: new Date(), idDocument: null },
          select: { id: true },
        });
        return { saved: true, unused: current.idDocumentKey };
      });
    } catch (error) {
      // The change may have been saved before the connection failed, so the new file is kept.
      this.logger.error({ key }, "An uploaded ID document may be unused. Check it and delete it if so");
      throw error;
    }
  }

  private async discard(key: string): Promise<void> {
    try {
      await this.store.delete(key);
    } catch (error) {
      this.logger.error({ key, err: error }, "An unused ID document was not deleted. Delete it by hand");
    }
  }
}

function notReplaceable(): ApiException {
  return new ApiException("INVALID_TRANSITION", "The ID document can only be changed on a draft or rejected profile");
}
