"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { BookingAction, BookingResponse } from "@krafta/api-client";

import { createBrowserApiClient } from "@/lib/api/browser";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";

const ACTION_LABEL: Partial<Record<BookingAction, string>> = {
  cancel: "Cancel request",
  pay: "Choose payment",
  release: "Release escrow",
  dispute: "Raise a dispute",
  "work-done": "Mark work done",
  "confirm-cash": "Confirm cash received",
  review: "Leave a review",
  accept: "Accept request",
  reject: "Decline request",
};

export function BookingActionPanel({ booking }: { booking: BookingResponse }) {
  const router = useRouter();
  const [dialogAction, setDialogAction] = useState<"cancel" | "dispute" | "review" | "accept" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [rating, setRating] = useState(5);
  const [price, setPrice] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [busy, setBusy] = useState(false);

  async function perform(
    action: BookingAction,
    payload?: {
      reason?: string;
      method?: "ESCROW" | "CASH";
      rating?: number;
      comment?: string;
      priceQuoted?: number;
      scheduledFor?: string;
    },
  ) {
    setBusy(true);
    try {
      const api = createBrowserApiClient();
      switch (action) {
        case "cancel":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/cancel", {
            params: { path: { id: booking.id } },
            body: payload?.reason ? { reason: payload.reason } : {},
          }));
          break;
        case "pay":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/pay", {
            params: { path: { id: booking.id } },
            body: { method: payload?.method ?? "ESCROW" },
          }));
          break;
        case "release":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/release", {
            params: { path: { id: booking.id } },
          }));
          break;
        case "work-done":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/work-done", {
            params: { path: { id: booking.id } },
          }));
          break;
        case "confirm-cash":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/confirm-cash", {
            params: { path: { id: booking.id } },
          }));
          break;
        case "dispute":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/dispute", {
            params: { path: { id: booking.id } },
            body: { reason: payload?.reason ?? "" },
          }));
          break;
        case "review":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/review", {
            params: { path: { id: booking.id } },
            body: { rating: payload?.rating ?? 5, comment: payload?.comment ?? "" },
          }));
          break;
        case "accept":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/accept", {
            params: { path: { id: booking.id } },
            body: {
              priceQuoted: payload?.priceQuoted ?? 0,
              scheduledFor: payload?.scheduledFor,
            },
          }));
          break;
        case "reject":
          unwrapApiResult(await api.POST("/v1/bookings/{id}/reject", {
            params: { path: { id: booking.id } },
          }));
          break;
        default:
          return;
      }

      toast.success(action === "pay" ? "Payment choice saved" : "Booking updated");
      setDialogAction(null);
      setReason("");
      setComment("");
      setPrice("");
      setScheduledFor("");
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        toast.error(error.message);
        if (error.code === "INVALID_TRANSITION") router.refresh();
      } else {
        console.error("Booking action failed", error);
        toast.error("Could not complete the action. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const buttons = booking.allowedActions.filter(
    (action): action is "cancel" | "pay" | "release" | "dispute" | "work-done" | "confirm-cash" | "review" | "accept" | "reject" =>
      action in ACTION_LABEL,
  );
  if (buttons.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {buttons.map((action) =>
          action === "pay" ? (
            <div className="flex flex-wrap gap-2" key={action}>
              <Button type="button" disabled={busy} onClick={() => perform("pay", { method: "ESCROW" })}>
                Pay with escrow
              </Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => perform("pay", { method: "CASH" })}>
                Pay in cash
              </Button>
            </div>
          ) : action === "work-done" || action === "confirm-cash" || action === "release" ? (
            <Button
              key={action}
              type="button"
              variant={action === "release" ? "sky" : "solid"}
              disabled={busy}
              onClick={() => perform(action)}
            >
              {ACTION_LABEL[action]}
            </Button>
          ) : (
            <Button
              key={action}
              type="button"
              variant={action === "cancel" ? "outline" : "solid"}
              disabled={busy}
              onClick={() => setDialogAction(action)}
            >
              {ACTION_LABEL[action]}
            </Button>
          ),
        )}
      </div>

      <Dialog
        open={dialogAction !== null}
        onOpenChange={(open) => setDialogAction(open ? dialogAction : null)}
        title={
          dialogAction === "cancel"
            ? "Cancel this booking?"
            : dialogAction === "dispute"
              ? "Tell us what went wrong"
              : dialogAction === "review"
                ? "Review the completed work"
                : dialogAction === "accept"
                  ? "Accept this request"
                  : "Decline this request?"
        }
        description={
          dialogAction === "cancel"
            ? "The professional will be notified that the request was cancelled."
            : dialogAction === "dispute"
              ? "Your reason will be shared with the professional and the admin team."
              : dialogAction === "review"
                ? "Your rating and comment will be shown on the professional’s public profile."
                : dialogAction === "accept"
                  ? "Set the price and date you can do the work."
                  : "The customer will be told you cannot take this request."
        }
      >
        {dialogAction === "accept" ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void perform("accept", {
                priceQuoted: Number(price),
                scheduledFor: new Date(scheduledFor).toISOString(),
              });
            }}
          >
            <label className="block space-y-1.5 text-sm font-semibold">
              Your price (₦)
              <Input required type="number" min={1} max={10_000_000} step={1} value={price} onChange={(event) => setPrice(event.target.value)} />
            </label>
            <label className="block space-y-1.5 text-sm font-semibold">
              Scheduled date and time
              <Input required type="datetime-local" value={scheduledFor} onChange={(event) => setScheduledFor(event.target.value)} />
            </label>
            <Button disabled={busy} type="submit">Accept and send quote</Button>
          </form>
        ) : dialogAction === "reject" ? (
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={() => setDialogAction(null)}>Keep request</Button>
            <Button type="button" variant="danger" disabled={busy} onClick={() => perform("reject")}>Decline request</Button>
          </div>
        ) : dialogAction === "review" ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void perform("review", { rating, comment });
            }}
          >
            <label className="block space-y-1.5 text-sm font-semibold">
              Rating
              <select
                value={rating}
                onChange={(event) => setRating(Number(event.target.value))}
                className="min-h-11 w-full border border-ink/30 bg-white px-3 text-base"
              >
                {[5, 4, 3, 2, 1].map((score) => (
                  <option value={score} key={score}>{score} / 5</option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm font-semibold">
              Comment
              <Textarea required minLength={1} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} />
            </label>
            <Button disabled={busy} type="submit">Submit review</Button>
          </form>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!dialogAction) return;
              void perform(dialogAction, { reason });
            }}
          >
            {dialogAction === "cancel" ? (
              <label className="block space-y-1.5 text-sm font-semibold">
                Reason <span className="font-normal text-ink-muted">(optional)</span>
                <Input maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
            ) : (
              <label className="block space-y-1.5 text-sm font-semibold">
                Dispute reason
                <Textarea required minLength={1} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
            )}
            <Button disabled={busy} type="submit" variant={dialogAction === "cancel" ? "danger" : "solid"}>
              {dialogAction === "cancel" ? "Confirm cancellation" : "Submit dispute"}
            </Button>
          </form>
        )}
      </Dialog>
    </>
  );
}
