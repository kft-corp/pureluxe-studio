import { notFound } from "next/navigation";

import { hasPermission } from "@pureluxe/shared";

import { ImportsPageContent } from "@/components/imports";
import { ShellModulePage } from "@/components/shell";
import { CLIENTS_IMPORT_ENABLED } from "@/config/features";
import { pageCopy } from "@/config/page-copy";
import { requireActiveStudioSession } from "@/lib/auth/session-with-permissions";
import { listImportBatchRecords } from "@/lib/imports";
import { pageRoutes } from "@/lib/routes";

export default async function ClientsImportPage() {
  if (!CLIENTS_IMPORT_ENABLED) {
    notFound();
  }

  const session = await requireActiveStudioSession();
  const canWrite =
    hasPermission(session.permissions, "clients.write") ||
    hasPermission(session.permissions, "knowledge.write");

  const { batches } = await listImportBatchRecords({ limit: 50 });
  const clientBatches = batches.filter(
    (batch) => batch.workbook_kind === "clients",
  );

  return (
    <ShellModulePage module="clients" {...pageCopy.clientsImport}>
      <ImportsPageContent
        initialBatches={clientBatches}
        canWrite={canWrite}
        templateKinds={["clients"]}
        afterApplyHref={pageRoutes.clientsImport}
      />
    </ShellModulePage>
  );
}
