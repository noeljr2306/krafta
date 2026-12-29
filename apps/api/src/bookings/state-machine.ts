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

/** Actions that have a route. The others are refused and never listed in `allowedActions`. */
export const BUILT_ACTIONS = ["accept", "reject", "pay", "work-done", "release", "confirm-cash", "cancel"] as const satisfies Action[];
export type BuiltAction = (typeof BUILT_ACTIONS)[number];

type Condition = Partial<Pick<Booking, "cashConfirmedByPro" | "cashConfirmedByCustomer" | "workDoneAt">>;
export type BookingState = Pick<Booking, "status" | "priceQuoted"> & Required<Condition>;

interface Transition {
  action: Action;
  by: Actor;
  from: BookingStatus;
  to: BookingStatus;
  /** Values the booking must also have. Checked again by the update itself. */
  when?: Condition;
  /** The old app could accept a booking without a price. */
  needsPrice?: true;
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
  // Also needs workDoneAt to be set and escrowDeadline to have passed.
  { action: "auto-release", by: "SYSTEM", from: PAID, to: COMPLETED },

  { action: "dispute", by: CUSTOMER, from: PAID, to: DISPUTED },
  // The resolution decides between these two: release or refund.
  { action: "resolve", by: ADMIN, from: DISPUTED, to: COMPLETED },
  { action: "resolve", by: ADMIN, from: DISPUTED, to: CANCELLED },
];

/** The transitions this actor can make now. */
function available(actor: Actor, booking: BookingState): Transition[] {
  return TRANSITIONS.filter(
    ({ by, from, when = {}, needsPrice }) =>
      by === actor &&
      from === booking.status &&
      (!needsPrice || (booking.priceQuoted ?? 0) > 0) &&
      (Object.keys(when) as (keyof Condition)[]).every((field) => booking[field] === when[field]),
  );
}

/** Undefined when the action is not allowed. `to` chooses between transitions that share an action. */
export function findTransition(
  action: BuiltAction,
  actor: Actor,
  booking: BookingState,
  to?: BookingStatus,
): Transition | undefined {
  return available(actor, booking).find(
    (transition) => transition.action === action && (to === undefined || transition.to === to),
  );
}

/** Matches the booking only while the transition is still allowed. */
export function stillAllowed(id: string, { from, when, needsPrice }: Transition): Prisma.BookingWhereInput {
  return { ...when, id, status: from, ...(needsPrice && { priceQuoted: { gt: 0 } }) };
}

export function allowedActions(actor: Actor, booking: BookingState): BuiltAction[] {
  const actions = new Set(available(actor, booking).map(({ action }) => action));
  return BUILT_ACTIONS.filter((action) => actions.has(action));
}
