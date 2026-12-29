import { Injectable } from "@nestjs/common";
import { ApplicationStatus, BookingStatus, type Prisma } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { BLANK_PROFILE, missingFields } from "./profile.js";
import type { OwnProfile, TechnicianStats, UpdateProfileDto } from "./technicians.dto.js";

const WITH_USER = { user: { select: { name: true, image: true } } } satisfies Prisma.TechnicianInclude;
/** Without the old base64 column, which can be megabytes. */
type Profile = Omit<Prisma.TechnicianGetPayload<{ include: typeof WITH_USER }>, "idDocument">;

/** Statuses in which a profile can be submitted and its ID document changed. */
export const SUBMITTABLE: ApplicationStatus[] = [ApplicationStatus.DRAFT, ApplicationStatus.REJECTED];

/** A professional's own profile. */
@Injectable()
export class ProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string): Promise<OwnProfile> {
    return toOwnProfile(await this.load(userId));
  }

  /** Allowed in every status, and does not change it. */
  async update(userId: string, dto: UpdateProfileDto): Promise<OwnProfile> {
    const { id } = await this.load(userId);
    const { title, bio, skills, categories, city, area, baseRate, hourlyRate } = dto;
    const profile = await this.prisma.technician.update({
      where: { id },
      data: { title, bio, skillList: skills, categoryList: categories, city, area, baseRate, hourlyRate },
      include: WITH_USER,
    });
    return toOwnProfile(profile);
  }

  async submit(userId: string): Promise<OwnProfile> {
    const profile = await this.load(userId);
    assertSubmittable(profile);
    // Conditional, so that it cannot undo a decision made since the check above, or submit without
    // an ID document that the retention job has just deleted.
    const { count } = await this.prisma.technician.updateMany({
      where: { id: profile.id, applicationStatus: { in: SUBMITTABLE }, idDocumentKey: { not: null } },
      data: {
        applicationStatus: ApplicationStatus.PENDING,
        submittedAt: new Date(),
        rejectionReason: null,
        rejectedAt: null,
      },
    });
    if (count === 0) {
      assertSubmittable(await this.load(userId));
      throw notSubmittable();
    }
    return this.get(userId);
  }

  async stats(userId: string): Promise<TechnicianStats> {
    const { id, averageRating, reviewCount } = await this.load(userId);
    const completed = await this.prisma.booking.aggregate({
      where: { technicianId: id, status: BookingStatus.COMPLETED },
      _count: true,
      _sum: { priceQuoted: true },
    });
    return {
      totalEarnings: completed._sum.priceQuoted ?? 0,
      completedJobs: completed._count,
      averageRating,
      reviewCount,
    };
  }

  /** Signup creates the profile. An older account can lack one, and gets it here instead of a dead end. */
  private async load(userId: string): Promise<Profile> {
    const profile = await this.prisma.technician.findUnique({ where: { userId }, include: WITH_USER });
    if (profile) return profile;
    // Two requests can both get here. Prisma's upsert would fail for one of them.
    await this.prisma.technician.createMany({ data: { ...BLANK_PROFILE, userId }, skipDuplicates: true });
    return this.prisma.technician.findUniqueOrThrow({ where: { userId }, include: WITH_USER });
  }
}

function assertSubmittable(profile: Profile): void {
  if (!SUBMITTABLE.includes(profile.applicationStatus)) throw notSubmittable();
  const missing = missingFields(profile);
  if (missing.length > 0) {
    throw new ApiException("PROFILE_INCOMPLETE", "Complete your profile before submitting it", {
      missingFields: missing,
    });
  }
}

function notSubmittable(): ApiException {
  return new ApiException("INVALID_TRANSITION", "Only a draft or rejected profile can be submitted");
}

export function toOwnProfile(profile: Profile): OwnProfile {
  return {
    id: profile.id,
    name: profile.user.name,
    image: profile.user.image,
    title: profile.title,
    bio: profile.bio,
    skills: profile.skillList,
    categories: profile.categoryList,
    city: profile.city,
    area: profile.area,
    baseRate: profile.baseRate,
    hourlyRate: profile.hourlyRate,
    averageRating: profile.averageRating,
    reviewCount: profile.reviewCount,
    isVerified: profile.applicationStatus === ApplicationStatus.APPROVED,
    status: profile.applicationStatus,
    rejectionReason: profile.rejectionReason,
    submittedAt: profile.submittedAt,
    missingFields: missingFields(profile),
  };
}
