import type { Prisma, PrismaClient } from "@prisma/client";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Deletes everything, then adds demo data. Returns the emails of the demo accounts. */
export async function seedDatabase(prisma: PrismaClient, hashedPassword: string): Promise<string[]> {
  return prisma.$transaction(
    async (tx) => {
      await deleteAll(tx);
      return createAll(tx, hashedPassword);
    },
    { timeout: 60_000 },
  );
}

async function deleteAll(tx: Prisma.TransactionClient): Promise<void> {
  await tx.ledgerEntry.deleteMany();
  await tx.auditLog.deleteMany();
  await tx.review.deleteMany();
  await tx.booking.deleteMany();
  await tx.technician.deleteMany();
  // Sessions and accounts are deleted with their user.
  await tx.user.deleteMany();
  await tx.verificationToken.deleteMany();
}

async function createAll(tx: Prisma.TransactionClient, hashedPassword: string): Promise<string[]> {
  const now = Date.now();
  const at = (offset: number) => new Date(now + offset);

  const user = (name: string, email: string, role: "CUSTOMER" | "PROFESSIONAL" | "ADMIN", phone?: string) =>
    tx.user.create({ data: { name, email, role, phone, hashedPassword } });

  await user("Krafta Admin", "admin@krafta.local", "ADMIN");
  const ada = await user("Ada Customer", "ada@krafta.local", "CUSTOMER", "+234 800 000 0001");
  const tunde = await user("Tunde Customer", "tunde@krafta.local", "CUSTOMER", "+234 800 000 0002");

  const technician = async (
    name: string,
    email: string,
    profile: Pick<Prisma.TechnicianUncheckedCreateInput, "title" | "bio" | "city" | "area"> &
      Partial<Prisma.TechnicianUncheckedCreateInput> & { skillList: string[]; categoryList: string[] },
  ) => {
    const owner = await user(name, email, "PROFESSIONAL", "+234 800 000 0010");
    return tx.technician.create({
      data: {
        ...profile,
        userId: owner.id,
        // The web app reads these until it switches to the API.
        skills: profile.skillList.join(","),
        categories: profile.categoryList.join(","),
        isVerified: profile.applicationStatus === "APPROVED",
      },
    });
  };

  const maria = await technician("Maria Electric", "maria@krafta.local", {
    title: "Licensed Residential Electrician",
    bio: "Over 10 years of residential wiring, panel upgrades and emergency repairs.",
    skillList: ["Wiring", "Panel upgrades", "Emergency repairs"],
    categoryList: ["Electrical", "Appliance Repair"],
    baseRate: 15_000,
    hourlyRate: 8_000,
    city: "Lagos",
    area: "Lekki Phase 1",
    latitude: 6.4483,
    longitude: 3.4845,
    applicationStatus: "APPROVED",
    submittedAt: at(-60 * DAY),
    averageRating: 4.5,
    reviewCount: 2,
  });
  const james = await technician("James Plumbing", "james@krafta.local", {
    title: "Emergency Plumber",
    bio: "Fast response for leaks, blockages and bathroom or kitchen installations.",
    skillList: ["Leak detection", "Pipe replacement", "Bathroom installs"],
    categoryList: ["Plumbing"],
    baseRate: 12_000,
    hourlyRate: 7_000,
    city: "Lagos",
    area: "Yaba",
    latitude: 6.5173,
    longitude: 3.3869,
    applicationStatus: "APPROVED",
    submittedAt: at(-45 * DAY),
  });
  await technician("Ngozi Paints", "ngozi@krafta.local", {
    title: "Interior Painter",
    bio: "Clean interior painting for homes and small offices.",
    skillList: ["Interior painting", "Wall repair"],
    categoryList: ["Painting"],
    baseRate: 20_000,
    city: "Abuja",
    area: "Wuse 2",
    applicationStatus: "PENDING",
    submittedAt: at(-2 * DAY),
  });
  await technician("Bola Carpentry", "bola@krafta.local", {
    title: "Carpenter",
    bio: "Furniture repair.",
    skillList: ["Furniture repair"],
    categoryList: ["Carpentry"],
    city: "Ibadan",
    area: "Bodija",
    applicationStatus: "REJECTED",
    submittedAt: at(-10 * DAY),
    rejectionReason: "The ID photo is not readable. Please upload a clearer one.",
  });
  await technician("Emeka New", "emeka@krafta.local", {
    title: "New Professional",
    bio: "",
    skillList: [],
    categoryList: [],
    city: "",
    area: "",
    applicationStatus: "DRAFT",
  });

  const booking = (data: Omit<Prisma.BookingUncheckedCreateInput, "address"> & { address?: string }) =>
    tx.booking.create({ data: { address: "12 Demo Street, Lagos", ...data } });
  const ledger = (bookingId: string, amount: number, type: "HOLD" | "RELEASE" | "REFUND", createdAt: Date) =>
    tx.ledgerEntry.create({ data: { bookingId, amount, type, createdAt, provider: "simulated", reference: `seed-${type}` } });

  await booking({
    customerId: tunde.id,
    technicianId: maria.id,
    status: "PENDING",
    description: "Install a new water heater.",
    requestedAt: at(-2 * HOUR),
  });
  await booking({
    customerId: tunde.id,
    technicianId: james.id,
    status: "ACCEPTED",
    description: "Kitchen sink leak and low water pressure.",
    requestedAt: at(-DAY),
    scheduledFor: at(DAY),
    priceQuoted: 18_000,
  });
  await booking({
    customerId: ada.id,
    technicianId: james.id,
    status: "REJECTED",
    description: "Replace the pipes in a whole building.",
    requestedAt: at(-6 * DAY),
  });
  await booking({
    customerId: ada.id,
    technicianId: maria.id,
    status: "CANCELLED",
    description: "Fit two ceiling fans.",
    requestedAt: at(-5 * DAY),
    cancelledAt: at(-4 * DAY),
    cancelledById: ada.id,
    cancelReason: "No longer needed",
  });
  await booking({
    customerId: ada.id,
    technicianId: james.id,
    status: "CASH_PENDING",
    paymentMethod: "CASH",
    description: "Repair a toilet flush.",
    requestedAt: at(-3 * DAY),
    scheduledFor: at(-DAY),
    priceQuoted: 9_000,
    cashConfirmedByPro: true,
  });

  const paid = await booking({
    customerId: ada.id,
    technicianId: james.id,
    status: "PAID",
    paymentMethod: "ESCROW",
    escrowStatus: "HELD",
    description: "Install a new shower.",
    requestedAt: at(-2 * DAY),
    scheduledFor: at(2 * DAY),
    priceQuoted: 45_000,
  });
  await ledger(paid.id, 45_000, "HOLD", at(-DAY));

  const workDone = await booking({
    customerId: tunde.id,
    technicianId: maria.id,
    status: "PAID",
    paymentMethod: "ESCROW",
    escrowStatus: "HELD",
    description: "Rewire the living room sockets.",
    requestedAt: at(-4 * DAY),
    scheduledFor: at(-DAY),
    workDoneAt: at(-12 * HOUR),
    escrowDeadline: at(36 * HOUR),
    priceQuoted: 30_000,
  });
  await ledger(workDone.id, 30_000, "HOLD", at(-3 * DAY));

  const disputed = await booking({
    customerId: ada.id,
    technicianId: maria.id,
    status: "DISPUTED",
    paymentMethod: "ESCROW",
    escrowStatus: "DISPUTED",
    description: "Repair the generator changeover switch.",
    disputeReason: "The switch stopped working the next day.",
    requestedAt: at(-8 * DAY),
    scheduledFor: at(-3 * DAY),
    workDoneAt: at(-3 * DAY),
    escrowDeadline: at(-DAY),
    priceQuoted: 25_000,
  });
  await ledger(disputed.id, 25_000, "HOLD", at(-7 * DAY));

  const completedEscrow = await booking({
    customerId: ada.id,
    technicianId: maria.id,
    status: "COMPLETED",
    paymentMethod: "ESCROW",
    escrowStatus: "RELEASED",
    description: "Living room lights flickering and one socket not working.",
    requestedAt: at(-20 * DAY),
    scheduledFor: at(-18 * DAY),
    workDoneAt: at(-18 * DAY),
    escrowDeadline: at(-16 * DAY),
    completedAt: at(-17 * DAY),
    priceQuoted: 22_000,
  });
  await ledger(completedEscrow.id, 22_000, "HOLD", at(-19 * DAY));
  await ledger(completedEscrow.id, 22_000, "RELEASE", at(-17 * DAY));

  const completedCash = await booking({
    customerId: tunde.id,
    technicianId: maria.id,
    status: "COMPLETED",
    paymentMethod: "CASH",
    description: "Replace a broken light switch.",
    requestedAt: at(-30 * DAY),
    scheduledFor: at(-28 * DAY),
    completedAt: at(-28 * DAY),
    cashConfirmedByPro: true,
    cashConfirmedByCustomer: true,
    priceQuoted: 6_000,
  });

  const refunded = await booking({
    customerId: tunde.id,
    technicianId: james.id,
    status: "CANCELLED",
    paymentMethod: "ESCROW",
    escrowStatus: "REFUNDED",
    description: "Unblock the kitchen drain.",
    disputeReason: "Nobody came.",
    requestedAt: at(-15 * DAY),
    scheduledFor: at(-13 * DAY),
    cancelledAt: at(-11 * DAY),
    priceQuoted: 14_000,
  });
  await ledger(refunded.id, 14_000, "HOLD", at(-14 * DAY));
  await ledger(refunded.id, 14_000, "REFUND", at(-11 * DAY));

  await tx.review.createMany({
    data: [
      {
        bookingId: completedEscrow.id,
        customerId: ada.id,
        technicianId: maria.id,
        rating: 5,
        comment: "Arrived on time, fixed everything quickly and explained the problem.",
      },
      {
        bookingId: completedCash.id,
        customerId: tunde.id,
        technicianId: maria.id,
        rating: 4,
        comment: "Good work, a little late.",
      },
    ],
  });

  const users = await tx.user.findMany({ select: { email: true }, orderBy: { createdAt: "asc" } });
  return users.flatMap(({ email }) => email ?? []);
}
