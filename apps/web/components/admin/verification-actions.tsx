"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { AdminTechnician, IdDocumentLink } from "@krafta/api-client";

import { createBrowserApiClient } from "@/lib/api/browser";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";

export function VerificationActions({ technician }: { technician: AdminTechnician }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"document" | "reject" | null>(null);
  const [document, setDocument] = useState<IdDocumentLink | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function showDocument() {
    setBusy(true);
    try {
      const link = unwrapApiResult<IdDocumentLink>(
        await createBrowserApiClient().GET("/v1/admin/technicians/{id}/id-document", {
          params: { path: { id: technician.id } },
        }),
      );
      setDocument(link);
      setDialog("document");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the ID document.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(action: "approve" | "reject") {
    setBusy(true);
    try {
      const api = createBrowserApiClient();
      const result =
        action === "approve"
          ? await api.POST("/v1/admin/technicians/{id}/approve", {
              params: { path: { id: technician.id } },
            })
          : await api.POST("/v1/admin/technicians/{id}/reject", {
              params: { path: { id: technician.id } },
              body: { reason },
            });
      unwrapApiResult(result);
      toast.success(action === "approve" ? "Professional approved" : "Application rejected");
      setDialog(null);
      setReason("");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : "Could not update verification.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={showDocument}>View ID</Button>
        {technician.status === "PENDING" && (
          <>
            <Button type="button" disabled={busy} onClick={() => decide("approve")}>Approve</Button>
            <Button type="button" variant="danger" disabled={busy} onClick={() => setDialog("reject")}>Reject</Button>
          </>
        )}
      </div>
      <Dialog
        open={dialog === "document"}
        onOpenChange={(open) => setDialog(open ? "document" : null)}
        title={`ID document — ${technician.name ?? "Professional"}`}
        description={document ? `Secure link expires ${new Date(document.expiresAt).toLocaleString()}. Reopen to issue a fresh link.` : undefined}
      >
        {document && (document.contentType === "application/pdf" ? (
          <iframe title="Professional identity document" src={document.url} className="h-[70svh] w-full border border-ink/20" />
        ) : (
          // Signed URLs are private and short-lived; using img keeps the storage host out of Next image config.
          <img src={document.url} alt="Professional identity document" className="mx-auto max-h-[70svh] max-w-full object-contain" />
        ))}
      </Dialog>
      <Dialog
        open={dialog === "reject"}
        onOpenChange={(open) => setDialog(open ? "reject" : null)}
        title="Reject this application?"
        description="The professional will see this reason and can update their profile and submit again."
      >
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void decide("reject"); }}>
          <label className="block space-y-1.5 text-sm font-semibold">
            Reason
            <Textarea required minLength={1} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          <Button type="submit" variant="danger" disabled={busy}>Reject application</Button>
        </form>
      </Dialog>
    </>
  );
}
