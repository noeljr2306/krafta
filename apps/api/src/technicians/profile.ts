import type { Prisma, Technician } from "@prisma/client";

import type { RequiredField } from "./technicians.dto.js";

/** A new professional's profile, before they fill it in. `skills` and `categories` are the old columns. */
export const BLANK_PROFILE = {
  title: "",
  bio: "",
  skills: "",
  categories: "",
  city: "",
  area: "",
} satisfies Prisma.TechnicianCreateWithoutUserInput;

/** Fields a professional must fill in before an admin can verify them. */
export function missingFields(profile: Omit<Technician, "idDocument"> & { user: { name: string | null } }): RequiredField[] {
  const present: Record<RequiredField, boolean> = {
    name: Boolean(profile.user.name?.trim()),
    title: Boolean(profile.title.trim()),
    bio: Boolean(profile.bio.trim()),
    categories: profile.categoryList.length > 0,
    city: Boolean(profile.city.trim()),
    area: Boolean(profile.area.trim()),
    idDocument: Boolean(profile.idDocumentKey),
  };
  return (Object.keys(present) as RequiredField[]).filter((field) => !present[field]);
}
