import { getServiceClient } from "../client";
import { dbQueryError } from "../errors";

/** Private Supabase Storage bucket for Atlas / Rates workbook uploads. */
export const IMPORT_WORKBOOKS_BUCKET = "import-workbooks";

/** Soft max upload size (20 MiB) — matches storage bucket limit. */
export const IMPORT_WORKBOOK_MAX_BYTES = 20 * 1024 * 1024;

/** Build a stable storage path for an uploaded workbook. */
export function buildImportWorkbookPath(
  batchId: string,
  fileName: string,
): string {
  const safeName = fileName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
  return `imports/${batchId}/${safeName || "workbook.xlsx"}`;
}

/** Upload workbook bytes (service_role). */
export async function uploadImportWorkbook(
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  const supabase = getServiceClient();
  const { error } = await supabase.storage
    .from(IMPORT_WORKBOOKS_BUCKET)
    .upload(path, bytes, {
      contentType,
      upsert: true,
    });

  if (error) {
    throw dbQueryError(error);
  }
}

/** Download workbook bytes for dry-run / apply. */
export async function downloadImportWorkbook(
  path: string,
): Promise<Uint8Array> {
  const supabase = getServiceClient();
  const { data, error } = await supabase.storage
    .from(IMPORT_WORKBOOKS_BUCKET)
    .download(path);

  if (error || !data) {
    throw dbQueryError(error ?? { message: "Failed to download import workbook" });
  }

  const buffer = await data.arrayBuffer();
  return new Uint8Array(buffer);
}
