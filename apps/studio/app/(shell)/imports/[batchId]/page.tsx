import { importBatchIdSchema } from "@pureluxe/shared";

import { ImportBatchDetail } from "@/components/imports";
import { ShellModulePage } from "@/components/shell";
import { pageCopy } from "@/config/page-copy";
import { getImportBatchRecord } from "@/lib/imports";

type PageProps = {
  params: Promise<{ batchId: string }>;
};

export default async function ImportBatchPage({ params }: PageProps) {
  const { batchId: raw } = await params;
  const batchId = importBatchIdSchema.parse(raw);
  const { batch } = await getImportBatchRecord(batchId);

  return (
    <ShellModulePage module="knowledge" {...pageCopy.importBatch}>
      <ImportBatchDetail batch={batch} />
    </ShellModulePage>
  );
}
