import { Injectable, Logger, type OnApplicationShutdown, type OnModuleDestroy } from "@nestjs/common";
import { Role } from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service.js";
import { audiencesOf, type BookingEvent, bookingMessage, type Content, verificationMessage } from "./messages.js";
import { Notifier } from "./notifier.js";

const PERSON = { id: true, name: true, email: true, deactivatedAt: true } as const;
interface Person {
  id: string;
  email: string | null;
  deactivatedAt: Date | null;
}
type Context = { event: string } & ({ bookingId: string } | { technicianId: string });

/**
 * Tells people what happened. Call it only after the transaction has committed. It returns at once and never
 * throws: a message that cannot be sent is logged, and the change it is about stays.
 */
@Injectable()
export class NotificationsService implements OnModuleDestroy, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly pending = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: Notifier,
  ) {}

  booking(event: BookingEvent, bookingId: string): void {
    this.inBackground({ event, bookingId }, async (context) => {
      const audiences = audiencesOf(event);
      const [booking, admins] = await Promise.all([
        this.prisma.booking.findUniqueOrThrow({
          where: { id: bookingId },
          select: {
            ...{ id: true, priceQuoted: true, scheduledFor: true },
            customer: { select: PERSON },
            technician: { select: { user: { select: PERSON } } },
          },
        }),
        audiences.includes("admin") ? this.prisma.user.findMany({ where: { role: Role.ADMIN }, select: PERSON }) : [],
      ]);
      const { customer, technician } = booking;
      const people = { customer: [customer], professional: [technician.user], admin: admins };
      const facts = { ...booking, customer: customer.name, professional: technician.user.name };
      await Promise.all(
        audiences.flatMap((audience) => {
          const content = bookingMessage(event, audience, facts);
          return content ? people[audience].map((person) => this.deliver(context, person, content)) : [];
        }),
      );
    });
  }

  /** `rejectionReason` is null when the profile was approved. */
  verification(technicianId: string, rejectionReason: string | null): void {
    const event = rejectionReason === null ? "profile-approved" : "profile-rejected";
    this.inBackground({ event, technicianId }, async (context) => {
      const { user } = await this.prisma.technician.findUniqueOrThrow({
        where: { id: technicianId },
        select: { user: { select: PERSON } },
      });
      await this.deliver(context, user, verificationMessage(rejectionReason));
    });
  }

  /** Waits for the messages that are being sent. */
  async settled(): Promise<void> {
    while (this.pending.size > 0) await Promise.all(this.pending);
  }

  /** While the database is still connected. */
  onModuleDestroy(): Promise<void> {
    return this.settled();
  }

  /** Again, for requests that finished while the server was closing. */
  onApplicationShutdown(): Promise<void> {
    return this.settled();
  }

  private inBackground(context: Context, work: (context: Context) => Promise<void>): void {
    const task = work(context)
      .catch((error: unknown) => this.logger.error({ ...context, err: error }, "Notification could not be prepared"))
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
  }

  /** One person's failure does not stop the others. A deactivated user can no longer sign in, so is not told. */
  private async deliver(context: Context, { id: userId, email, deactivatedAt }: Person, content: Content): Promise<void> {
    if (!email || deactivatedAt) return;
    try {
      await this.notifier.send({ to: email, ...content });
    } catch (error) {
      this.logger.error({ ...context, userId, err: error }, "Notification was not sent");
    }
  }
}
