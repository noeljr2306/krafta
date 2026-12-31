"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { createBrowserApiClient } from "@/lib/api/browser";
import { ApiRequestError, unwrapApiResult } from "@/lib/api/errors";

export function UserStatusAction({ id, deactivated }: { id: string; deactivated: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function changeStatus() {
    setBusy(true);
    try {
      const api = createBrowserApiClient();
      const result = deactivated
        ? await api.POST("/v1/admin/users/{id}/reactivate", { params: { path: { id } } })
        : await api.POST("/v1/admin/users/{id}/deactivate", { params: { path: { id } } });
      unwrapApiResult(result);
      toast.success(deactivated ? "Account reactivated" : "Account deactivated");
      setConfirmOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : "Could not update account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant={deactivated ? "outline" : "danger"}
        disabled={busy}
        onClick={() => setConfirmOpen(true)}
      >
        {deactivated ? "Reactivate" : "Deactivate"}
      </Button>
      <Dialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={deactivated ? "Reactivate this account?" : "Deactivate this account?"}
        description={
          deactivated
            ? "The user will be able to sign in and use their account again."
            : "The user will lose access to their account until an admin reactivates it."
        }
      >
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmOpen(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={deactivated ? "solid" : "danger"}
            disabled={busy}
            onClick={() => void changeStatus()}
          >
            Confirm {deactivated ? "reactivation" : "deactivation"}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
