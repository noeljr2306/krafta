import type { Message } from "./notifier.js";

export type BookingEvent =
  | "new-lead"
  | "accepted"
  | "rejected"
  | "paid"
  | "work-done"
  | "released"
  | "disputed"
  | "resolved-release"
  | "resolved-refund";

export type Audience = "customer" | "professional" | "admin";
export type Content = Omit<Message, "to">;

export interface BookingFacts {
  id: string;
  customer: string | null;
  professional: string | null;
  priceQuoted: number | null;
  scheduledFor: Date | null;
  escrowDeadline: Date | null;
}

const naira = (amount: number | null) => (amount === null ? "The payment" : `NGN ${amount.toLocaleString("en-NG")}`);
const date = (value: Date) =>
  value.toLocaleString("en-NG", { dateStyle: "full", timeStyle: "short", timeZone: "Africa/Lagos" });

const RESOLVED = "An admin has resolved the dispute";

/**
 * Who hears about each event, and what they read. Email is less private than the app, so addresses, phone
 * numbers, the job description, dispute reasons and the admin's note are left out.
 */
const BOOKING_MESSAGES: Record<BookingEvent, Partial<Record<Audience, (facts: BookingFacts) => [string, string]>>> = {
  "new-lead": {
    professional: ({ customer }) => [
      "You have a new booking request",
      `${customer ?? "A customer"} has asked to book you. Sign in to see the job, then accept it with a price or reject it.`,
    ],
  },
  accepted: {
    customer: ({ professional, priceQuoted, scheduledFor }) => [
      "Your booking was accepted",
      `${professional ?? "The professional"} has accepted your booking. Price: ${naira(priceQuoted)}.` +
        `${scheduledFor ? ` Date: ${date(scheduledFor)}.` : ""} Sign in to choose how to pay.`,
    ],
  },
  rejected: {
    customer: ({ professional }) => [
      "Your booking was not accepted",
      `${professional ?? "The professional"} cannot take your booking. You have not been charged. Sign in to find someone else.`,
    ],
  },
  paid: {
    professional: ({ customer, priceQuoted }) => [
      "Your customer has paid",
      `${customer ?? "The customer"} has paid. ${naira(priceQuoted)} is now held for you until the work is done.`,
    ],
  },
  "work-done": {
    customer: ({ professional, escrowDeadline }) => [
      "Your job was marked as done",
      `${professional ?? "The professional"} has marked the work as done. Sign in ` +
        `${escrowDeadline ? `before ${date(escrowDeadline)}` : "within 48 hours"} to release the payment, ` +
        "or to raise a dispute if something is wrong. After that the payment can be released automatically.",
    ],
  },
  released: {
    professional: ({ priceQuoted }) => [
      "Your payment was released",
      `${naira(priceQuoted)} has been released to you, and the booking is complete.`,
    ],
  },
  disputed: {
    professional: ({ customer }) => [
      "A booking is in dispute",
      `${customer ?? "The customer"} has raised a dispute. The payment stays held until an admin decides. Sign in to see the reason.`,
    ],
    admin: () => ["A dispute needs a decision", "A customer has raised a dispute. Sign in to review and resolve it."],
  },
  "resolved-release": {
    customer: () => ["Your dispute was resolved", `${RESOLVED}. The payment was released to the professional.`],
    professional: () => ["The dispute was resolved", `${RESOLVED}. The payment was released to you.`],
  },
  "resolved-refund": {
    customer: () => ["Your dispute was resolved", `${RESOLVED}. The payment was refunded to you.`],
    professional: () => ["The dispute was resolved", `${RESOLVED}. The payment was refunded to the customer.`],
  },
};

export function audiencesOf(event: BookingEvent): Audience[] {
  return Object.keys(BOOKING_MESSAGES[event]) as Audience[];
}

/** Undefined when this audience does not hear about the event. */
export function bookingMessage(event: BookingEvent, audience: Audience, facts: BookingFacts): Content | undefined {
  const message = BOOKING_MESSAGES[event][audience]?.(facts);
  return message && { subject: message[0], text: `${message[1]}\n\nBooking: ${facts.id}` };
}

/** `rejectionReason` is null when the profile was approved. */
export function verificationMessage(rejectionReason: string | null): Content {
  return rejectionReason === null
    ? { subject: "Your profile was approved", text: "Your profile is now public, and customers can book you." }
    : {
        subject: "Your profile was not approved",
        text: `Reason: ${rejectionReason}\n\nSign in to correct your profile and submit it again.`,
      };
}
