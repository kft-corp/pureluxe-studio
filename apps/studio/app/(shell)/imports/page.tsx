import { hasPermission } from "@pureluxe/shared";

import { ImportsPageContent } from "@/components/imports";
import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";
import { requireActiveStudioSession } from "@/lib/auth/session-with-permissions";
import { listImportBatchRecords } from "@/lib/imports";

export default async function ImportsPage() {
  const session = await requireActiveStudioSession();
  const canWrite = hasPermission(session.permissions, "knowledge.write");
  const { batches } = await listImportBatchRecords({ limit: 50 });

  return (
    <ShellModulePage module="knowledge" {...pageCopy.imports}>
      <ImportsPageContent
        initialBatches={batches}
        canWrite={canWrite}
        templateKinds={["atlas_kb", "rates", "clients"]}
      />
    </ShellModulePage>
  );
}
