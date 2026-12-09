import { readFile } from "node:fs/promises";
import path from "node:path";

import { AppError, importMessages, type ImportWorkbookKind } from "@pureluxe/shared";

const TEMPLATE_FILES = {
  atlas_kb: "PureLuxe_Atlas_KB.xlsx",
  rates: "PureLuxe_Rates.xlsx",
  clients: "PureLuxe_Clients.xlsx",
} as const satisfies Record<ImportWorkbookKind, string>;

const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Load a founder Excel template from docs/excel sheets/templates.
 * Paths resolve from the Studio app cwd (apps/studio).
 */
export async function readImportWorkbookTemplate(
  kind: ImportWorkbookKind,
): Promise<{ fileName: string; bytes: Buffer; contentType: string }> {
  const fileName = TEMPLATE_FILES[kind];
  const filePath = path.resolve(
    process.cwd(),
    "../../docs/excel sheets/templates",
    fileName,
  );

  try {
    const bytes = await readFile(filePath);
    return { fileName, bytes, contentType: XLSX_CONTENT_TYPE };
  } catch (cause) {
    throw new AppError({
      userMessage: importMessages.error.templateNotFound,
      code: "import.template_not_found",
      status: 404,
      cause,
    });
  }
}
