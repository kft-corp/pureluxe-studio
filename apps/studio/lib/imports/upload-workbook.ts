import { randomUUID } from "node:crypto";

import {
  buildImportWorkbookPath,
  createImportBatch,
  detectImportWorkbookKind,
  parseWorkbookBuffer,
  uploadImportWorkbook,
  type ImportBatch,
} from "@pureluxe/db";
import {
  AppError,
  IMPORT_WORKBOOK_MAX_BYTES,
  IMPORT_WORKBOOK_MIME_TYPES,
  importMessages,
  type ImportWorkbookKind,
} from "@pureluxe/shared";

import { assertImportWritePermission } from "./import-permissions";

function looksLikeXlsx(fileName: string): boolean {
  return fileName.trim().toLowerCase().endsWith(".xlsx");
}

function tabNameForKind(kind: ImportWorkbookKind): string {
  if (kind === "rates") {
    return "Contracts, Rates, Extras_And_Terms, Rate_Perks, Supplier_Codes";
  }
  if (kind === "clients") {
    return "Families, Clients";
  }
  return "Hotels, Cities, Airports, Country_Facts, Season_Windows, Visa_Rules, Destination_Facts, Audience_Notes, Rooms, Contacts, Media, Stay_Info, Consortia, Partner_Perks, Amenities, Nearby_POIs, Property_Reports, Feedback, Itineraries, Experiences";
}

/**
 * Accept multipart workbook upload, store in import-workbooks, create batch.
 * Workbook kind is detected from sheet names (Atlas / Rates / Clients).
 */
export async function uploadImportWorkbookRequest(
  formData: FormData,
  actor: { memberId: string; permissions?: string[] },
): Promise<{ batch: ImportBatch }> {
  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    throw new AppError({
      userMessage: importMessages.error.fileRequired,
      code: "import.file_required",
      status: 400,
    });
  }

  const fileName = fileEntry.name?.trim() || "workbook.xlsx";
  if (!looksLikeXlsx(fileName)) {
    throw new AppError({
      userMessage: importMessages.error.fileTypeInvalid,
      code: "import.file_type_invalid",
      status: 400,
    });
  }

  if (fileEntry.size <= 0) {
    throw new AppError({
      userMessage: importMessages.error.fileRequired,
      code: "import.file_empty",
      status: 400,
    });
  }

  if (fileEntry.size > IMPORT_WORKBOOK_MAX_BYTES) {
    throw new AppError({
      userMessage: importMessages.error.fileTooLarge,
      code: "import.file_too_large",
      status: 400,
    });
  }

  const mime =
    fileEntry.type?.trim() ||
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const allowed = new Set<string>(IMPORT_WORKBOOK_MIME_TYPES);
  if (mime && !allowed.has(mime) && mime !== "") {
    if (mime.startsWith("image/") || mime.startsWith("text/")) {
      throw new AppError({
        userMessage: importMessages.error.fileTypeInvalid,
        code: "import.file_type_invalid",
        status: 400,
      });
    }
  }

  const batchId = randomUUID();
  const sourcePath = buildImportWorkbookPath(batchId, fileName);
  const bytes = new Uint8Array(await fileEntry.arrayBuffer());

  let workbookKind: ImportWorkbookKind;
  try {
    const parsed = await parseWorkbookBuffer(bytes);
    workbookKind = detectImportWorkbookKind(parsed);
  } catch (cause) {
    if (cause instanceof AppError) throw cause;
    throw new AppError({
      userMessage: importMessages.error.workbookInvalid,
      code: "import.workbook_invalid",
      status: 400,
      cause,
    });
  }

  assertImportWritePermission(actor.permissions, workbookKind);

  try {
    await uploadImportWorkbook(sourcePath, bytes, mime);
  } catch (cause) {
    throw new AppError({
      userMessage: importMessages.error.uploadFailed,
      code: "import.upload_failed",
      status: 503,
      cause,
    });
  }

  const batch = await createImportBatch({
    id: batchId,
    source_path: sourcePath,
    workbook_kind: workbookKind,
    tab_name: tabNameForKind(workbookKind),
    dry_run: true,
    started_by_id: actor.memberId,
    meta: {
      status: "pending",
      original_file_name: fileName,
      content_type: mime,
      size_bytes: fileEntry.size,
      detected_kind: workbookKind,
    },
  });

  return { batch };
}
