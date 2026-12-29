import { type Booking, BookingStatus, type Prisma, Role } from "@prisma/client";

/** Who acts on a booking. `SYSTEM` is the auto-release job. */
export type Actor = Role | "SYSTEM";

export type Action =
  | "accept"
  | "reject"
  | "cancel"
  | "pay"
  | "confirm-cash"
  | "work-done"
  | "release"
  | "auto-release"
  | "dispute"
  | "resolve";

/**
 * Actions a person can take, in the order `allowedActions` lists them. The auto-release job has the other one.
 * `review` is not a transition: it leaves the booking as it is, and belongs to ReviewsService.
 */
export const USER_ACTIONS = [
  "accept",
  "reject",
  "pay",
  "work-done",
  "release",
  "confirm-cash",
  "dispute",
  "resolve",
  "cancel",
  "review",
] as const satisfies (Action | "review")[];
export type UserAction = (typeof USER_ACTIONS)[number];

type Condition = Partial<Pick<Booking, "cashConfirmedByPro" | "cashConfirmedByCustomer" | "workDoneAt">>;
export type BookingState = Pick<Booking, "status" | "priceQuoted" | "escrowDeadline"> & Required<Condition>;

interface Transition {
  action: Action;
  by: Actor;
  from: BookingStatus;
  to: BookingStatus;
  /** Values the booking must also have. Checked again by the update itself. */
  when?: Condition;
  /** The old app could accept a booking without a price. */
  needsPrice?: true;
  /** The work must be marked done, and the 48 hours after it must be over. */
  needsDeadlinePassed?: true;
}

const { PENDING, ACCEPTED, CASH_PENDING, PAID, DISPUTED, REJECTED, COMPLETED, CANCELLED } = BookingStatus;
const { CUSTOMER, PROFESSIONAL, ADMIN } = Role;

/**
 * The whole state machine, as in docs/backend/data-model.md. Anything not listed is refused.
 * A booking starts as PENDING. REJECTED, COMPLETED and CANCELLED are final.
 */
export const TRANSITIONS: readonly Transition[] = [
  { action: "accept", by: PROFESSIONAL, from: PENDING, to: ACCEPTED },
  { action: "reject", by: PROFESSIONAL, from: PENDING, to: REJECTED },

  { action: "cancel", by: CUSTOMER, from: PENDING, to: CANCELLED },
  { action: "cancel", by: CUSTOMER, from: ACCEPTED, to: CANCELLED },
  {
    ...{ action: "cancel", by: CUSTOMER, from: CASH_PENDING, to: CANCELLED },
    when: { cashConfirmedByPro: false, cashConfirmedByCustomer: false },
  },

  // The payment method decides between these two.
  { action: "pay", by: CUSTOMER, from: ACCEPTED, to: PAID, needsPrice: true },
  { action: "pay", by: CUSTOMER, from: ACCEPTED, to: CASH_PENDING, needsPrice: true },

  // Only the second confirmation completes the booking. The first leaves it CASH_PENDING.
  { action: "confirm-cash", by: CUSTOMER, from: CASH_PENDING, to: COMPLETED, when: { cashConfirmedByCustomer: false } },
  { action: "confirm-cash", by: PROFESSIONAL, from: CASH_PENDING, to: COMPLETED, when: { cashConfirmedByPro: false } },

  // Starts the release countdown.
  { action: "work-done", by: PROFESSIONAL, from: PAID, to: PAID, when: { workDoneAt: null } },
  { action: "release", by: CUSTOMER, from: PAID, to: COMPLETED },
  { action: "auto-release", by: "SYSTEM", from: PAID, to: COMPLETED, needsDeadlinePassed: true },

  { action: "dispute", by: CUSTOMER, from: PAID, to: DISPUTED },
  // The resolution decides between these two: release or refund.
  { action: "resolve", by: ADMIN, from: DISPUTED, to: COMPLETED },
  { action: "resolve", by: ADMIN, from: DISPUTED, to: CANCELLED },
];

/** The transitions this actor can make now. */
function available(actor: Actor, booking: BookingState): Transition[] {
  return TRANSITIONS.filter(
    ({ by, from, when = {}, needsPrice, needsDeadlinePassed }) =>
      by === actor &&
      from === booking.status &&
      (!needsPrice || (booking.priceQuoted ?? 0) > 0) &&
      (!needsDeadlinePassed || deadlinePassed(booking)) &&
      (Object.keys(when) as (keyof Condition)[]).every((field) => booking[field] === when[field]),
  );
}

/** The old app set a deadline when the customer paid, so the deadline alone is not enough. */
function deadlinePassed({ workDoneAt, escrowDeadline }: BookingState): boolean {
  return workDoneAt !== null && escrowDeadline !== null && escrowDeadline <= new Date();
}

/** Undefined when the action is not allowed. `to` chooses between transitions that share an action. */
export function findTransition(
  action: Action,
  actor: Actor,
  booking: BookingState,
  to?: BookingStatus,
): Transition | undefined {
  return available(actor, booking).find(
    (transition) => transition.action === action && (to === undefined || transition.to === to),
  );
}

/** Matches the booking only while the transition is still allowed. */
export function stillAllowed(id: string, transition: Transition): Prisma.BookingWhereInput {
  const { from, when, needsPrice, needsDeadlinePassed } = transition;
  return {
    ...when,
    id,
    status: from,
    ...(needsPrice && { priceQuoted: { gt: 0 } }),
    ...(needsDeadlinePassed && { workDoneAt: { not: null }, escrowDeadline: { lte: new Date() } }),
  };
}

interface Circumstances {
  /** Null until the customer reviews the booking. */
  review: object | null;
  technician: { user: { deactivatedAt: Date | null } };
}

export function allowedActions(actor: Actor, booking: BookingState & Circumstances): UserAction[] {
  const actions = new Set<Action | "review">(available(actor, booking).map(({ action }) => action));
  // Paying checks this again, with the account locked.
  if (booking.technician.user.deactivatedAt) actions.delete("pay");
  if (actor === CUSTOMER && booking.status === COMPLETED && !booking.review) actions.add("review");
  return USER_ACTIONS.filter((action) => actions.has(action));
}
