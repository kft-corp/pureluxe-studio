import {
  importMessages,
  listImportBatchesQuerySchema,
} from "@pureluxe/shared";

import { apiFromError, apiSuccess } from "@/lib/api";
import { noStore } from "@/lib/api/route-handler";
import { requireApiAnyPermission } from "@/lib/auth/require-api-permission";
import {
  listImportBatchRecords,
  uploadImportWorkbookRequest,
} from "@/lib/imports";

/** List recent import batches. */
export async function GET(request: Request) {
  try {
    await requireApiAnyPermission("knowledge.write", "clients.write");
    const url = new URL(request.url);
    const query = listImportBatchesQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? undefined,
    });
    const data = await listImportBatchRecords(query);
    return noStore(
      apiSuccess(data, { message: importMessages.success.batchesListed }),
    );
  } catch (cause) {
    return apiFromError(cause);
  }
}

/** Multipart upload → store workbook + create import_batches row. */
export async function POST(request: Request) {
  try {
    const session = await requireApiAnyPermission(
      "knowledge.write",
      "clients.write",
    );
    const formData = await request.formData();
    const data = await uploadImportWorkbookRequest(formData, {
      memberId: session.memberId,
      permissions: session.permissions,
    });
    return apiSuccess(data, {
      status: 201,
      message: importMessages.success.uploaded,
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}
