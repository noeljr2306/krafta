import { ApiProperty } from "@nestjs/swagger";
import { BookingStatus, EscrowStatus, PaymentMethod } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from "class-validator";

import { blankToUndefined, PageQueryDto } from "../pagination/page-query.dto.js";
import { FutureDate } from "../validation/future-date.js";
import { MayBeOmitted, Text } from "../validation/text.js";
import { USER_ACTIONS, type UserAction } from "./state-machine.js";

const MAX_PRICE = 10_000_000;

export class CreateBookingDto {
  @ApiProperty({ type: String })
  @Text(50)
  technicianId!: string;

  @ApiProperty({ type: String, maxLength: 2000 })
  @Text(2000, { multiline: true })
  description!: string;

  @ApiProperty({ type: String, maxLength: 300 })
  @Text(300, { multiline: true })
  address!: string;

  @ApiProperty({ type: String, format: "date-time", required: false, description: "In the future, with a time zone" })
  @MayBeOmitted()
  @FutureDate()
  scheduledFor?: Date;
}

export class AcceptBookingDto {
  @ApiProperty({ type: "integer", minimum: 1, maximum: MAX_PRICE, description: "In whole naira" })
  @IsInt()
  @Min(1)
  @Max(MAX_PRICE)
  priceQuoted!: number;

  @ApiProperty({
    type: String,
    format: "date-time",
    required: false,
    description: "In the future, with a time zone. Required unless the customer set a date that is still in the future",
  })
  @MayBeOmitted()
  @FutureDate()
  scheduledFor?: Date;
}

export class CancelBookingDto {
  @ApiProperty({ type: String, required: false, maxLength: 500, description: "Shown to the professional" })
  @MayBeOmitted()
  @Text(500, { multiline: true })
  reason?: string;
}

export class DisputeBookingDto {
  @ApiProperty({ type: String, maxLength: 1000, description: "Shown to the professional and to admins" })
  @Text(1000, { multiline: true })
  reason!: string;
}

export const RESOLUTIONS = ["RELEASE", "REFUND"] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export class ResolveBookingDto {
  @ApiProperty({
    enum: RESOLUTIONS,
    enumName: "DisputeResolution",
    description: "RELEASE pays the professional, REFUND pays the customer back",
  })
  @IsIn(RESOLUTIONS)
  resolution!: Resolution;

  @ApiProperty({ type: String, maxLength: 1000, description: "Kept in the audit log. Not shown to either side" })
  @Text(1000, { multiline: true })
  note!: string;
}

export class PayBookingDto {
  @ApiProperty({ enum: PaymentMethod, enumName: "PaymentMethod", description: "ESCROW holds the money until release" })
  @IsIn(Object.values(PaymentMethod))
  method!: PaymentMethod;
}

const toStatuses = ({ value }: { value: unknown }) => {
  const text = blankToUndefined({ value });
  return typeof text === "string" ? text.split(",").map((status) => status.trim()) : text;
};

export class ListBookingsDto extends PageQueryDto {
  @ApiProperty({ type: String, required: false, description: "One or more statuses, separated by commas" })
  @Transform(toStatuses)
  @IsOptional()
  @IsIn(Object.values(BookingStatus), { each: true })
  status?: BookingStatus[];
}

const toBoolean = ({ value }: { value: unknown }) => {
  const text = blankToUndefined({ value });
  return text === "true" ? true : text === "false" ? false : text;
};

export class AdminListBookingsDto extends ListBookingsDto {
  @ApiProperty({
    type: Boolean,
    required: false,
    description: "Only bookings with money still held more than 7 days after their date",
  })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean()
  overdue?: boolean;

  @ApiProperty({ type: Boolean, required: false, description: "Only bookings that have a price" })
  @Transform(toBoolean)
  @IsOptional()
  @IsBoolean()
  priced?: boolean;
}

const PHONE = "Null until the professional accepts, and again if the booking is cancelled";

export class BookingCustomer {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  image!: string | null;

  @ApiProperty({ type: String, nullable: true, description: PHONE })
  phone!: string | null;
}

export class BookingTechnician {
  @ApiProperty({ type: String, description: "The ID of the public profile" })
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  image!: string | null;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String, nullable: true, description: PHONE })
  phone!: string | null;
}

export class BookingReview {
  @ApiProperty({ type: "integer", minimum: 1, maximum: 5 })
  rating!: number;

  @ApiProperty({ type: String })
  comment!: string;

  @ApiProperty({ type: Date })
  createdAt!: Date;
}

/** What the two participants and admins see. Never add an email. */
export class BookingResponse {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ enum: BookingStatus, enumName: "BookingStatus" })
  status!: BookingStatus;

  @ApiProperty({ type: BookingCustomer })
  customer!: BookingCustomer;

  @ApiProperty({ type: BookingTechnician })
  technician!: BookingTechnician;

  @ApiProperty({ type: String })
  description!: string;

  @ApiProperty({ type: String })
  address!: string;

  @ApiProperty({ type: "integer", nullable: true, description: "In whole naira. Set when accepted" })
  priceQuoted!: number | null;

  @ApiProperty({ enum: PaymentMethod, enumName: "PaymentMethod", nullable: true })
  paymentMethod!: PaymentMethod | null;

  @ApiProperty({ enum: EscrowStatus, enumName: "EscrowStatus" })
  escrowStatus!: EscrowStatus;

  @ApiProperty({ type: Date, nullable: true, description: "When held money is released to the professional" })
  escrowDeadline!: Date | null;

  @ApiProperty({ type: Boolean })
  cashConfirmedByPro!: boolean;

  @ApiProperty({ type: Boolean })
  cashConfirmedByCustomer!: boolean;

  @ApiProperty({ type: Date })
  requestedAt!: Date;

  @ApiProperty({ type: Date, nullable: true })
  scheduledFor!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  workDoneAt!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  completedAt!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  cancelledAt!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  cancelReason!: string | null;

  @ApiProperty({ type: String, nullable: true })
  disputeReason!: string | null;

  @ApiProperty({ type: BookingReview, nullable: true, description: "Null until the customer reviews the booking" })
  review!: BookingReview | null;

  @ApiProperty({
    enum: USER_ACTIONS,
    enumName: "BookingAction",
    isArray: true,
    description: "What the caller can do now. Show buttons from this list",
  })
  allowedActions!: UserAction[];
}

export class BookingPage {
  @ApiProperty({ type: [BookingResponse] })
  items!: BookingResponse[];

  @ApiProperty({ type: String, nullable: true })
  nextCursor!: string | null;
}
