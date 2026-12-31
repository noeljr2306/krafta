"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { createBrowserApiClient } from "@/lib/api/browser";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";

export function DisputeResolution({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [resolution, setResolution] = useState<"RELEASE" | "REFUND" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function resolve() {
    if (!resolution) return;
    setBusy(true);
    try {
      unwrapApiResult(await createBrowserApiClient().POST("/v1/admin/bookings/{id}/resolve", {
        params: { path: { id: bookingId } },
        body: { resolution, note },
      }));
      toast.success("Dispute resolution recorded");
      setResolution(null);
      setNote("");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : "Could not resolve dispute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => setResolution("RELEASE")}>Release to professional</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setResolution("REFUND")}>Refund customer</Button>
      </div>
      <Dialog
        open={resolution !== null}
        onOpenChange={(open) => setResolution(open ? resolution : null)}
        title={resolution === "RELEASE" ? "Release escrow?" : "Refund the customer?"}
        description="This decision is recorded in the admin audit log and cannot be undone."
      >
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void resolve(); }}>
          <label className="block space-y-1.5 text-sm font-semibold">
            Resolution note (admin only)
            <Textarea required minLength={1} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <Button type="submit" disabled={busy} variant={resolution === "REFUND" ? "danger" : "solid"}>
            Confirm resolution
          </Button>
        </form>
      </Dialog>
    </>
  );
}
