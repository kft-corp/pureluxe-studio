"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Modal, ModalButton, studioButtonClass } from "@/components/ui";
import { tripDetailCopy } from "@/config/page-copy";
import { restoreQuote } from "@/lib/api/trips";
import { showApiError, showSuccessToast } from "@/lib/feedback/toast";

/** Makes an earlier version the newest again, after a confirmation. */
export function RestoreQuoteButton({ tripId, version }: { tripId: string; version: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleRestore() {
    setLoading(true);
    try {
      const response = await restoreQuote(tripId, { version });
      showSuccessToast(response.message ?? "Quote version restored.");
      setOpen(false);
      router.refresh();
    } catch (error) {
      showApiError(error);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={studioButtonClass("secondary", "sm")}
      >
        Go back to this version
      </button>
      {open ? (
        <Modal
          open
          onClose={() => setOpen(false)}
          title={`Go back to version ${version}?`}
          description={`Studio saves a copy of it as the newest version. The current version stays in the list. Prices are the ones saved then, so check them again before sending. ${tripDetailCopy.restoreReopens}`}
          footer={
            <>
              <ModalButton onClick={() => setOpen(false)} disabled={loading}>
                Cancel
              </ModalButton>
              <ModalButton variant="primary" onClick={() => void handleRestore()} disabled={loading}>
                {loading ? "Saving…" : "Go back"}
              </ModalButton>
            </>
          }
        />
      ) : null}
    </>
  );
}
