/**
 * Workbook parse helpers — xlsx → tab rows; skip empty tabs; header validation.
 */
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { AppError, messages } from "@pureluxe/shared";

import { cellText } from "./cells";

export type WorkbookSheetRows = {
  name: string;
  headers: string[];
  /** 1-based Excel row number → column key → raw cell value */
  rows: Array<{ sheet_row: number; values: Record<string, unknown> }>;
};

export type ParsedWorkbook = {
  sheets: WorkbookSheetRows[];
};

function normalizeHeader(value: unknown): string | null {
  const text = cellText(value);
  if (!text) return null;
  return text.trim().toLowerCase();
}

function isRowEmpty(values: Record<string, unknown>): boolean {
  return Object.values(values).every((v) => cellText(v) == null);
}

function toNodeBuffer(
  buffer: ArrayBuffer | Buffer | Uint8Array,
): Buffer {
  if (Buffer.isBuffer(buffer)) return buffer;
  if (buffer instanceof ArrayBuffer) return Buffer.from(buffer);
  return Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/**
 * exceljs 4.x crashes reconciling openpyxl cell comments / threaded comments.
 * Strip comment parts from the zip so values/headers still load.
 */
async function stripXlsxComments(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  const toRemove: string[] = [];

  for (const name of Object.keys(zip.files)) {
    const lower = name.toLowerCase();
    if (
      lower.includes("comment") ||
      lower.includes("threadedcomment") ||
      lower.endsWith("person.xml")
    ) {
      toRemove.push(name);
    }
  }

  if (toRemove.length === 0) return buffer;

  for (const name of toRemove) {
    zip.remove(name);
  }

  // Drop broken comment relationships from worksheet .rels
  const relPaths = Object.keys(zip.files).filter((n) =>
    /xl\/worksheets\/_rels\/.+\.rels$/i.test(n),
  );
  for (const relPath of relPaths) {
    const file = zip.file(relPath);
    if (!file) continue;
    let xml = await file.async("string");
    const cleaned = xml.replace(
      /<Relationship[^>]*Target="[^"]*comment[^"]*"[^>]*\/>/gi,
      "",
    );
    if (cleaned !== xml) {
      zip.file(relPath, cleaned);
    }
  }

  return Buffer.from(
    await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }),
  );
}

/**
 * Parse an .xlsx buffer into named sheets with normalized lowercase headers.
 * Empty sheets (no header or no data rows) are omitted.
 */
export async function parseWorkbookBuffer(
  buffer: ArrayBuffer | Buffer | Uint8Array,
): Promise<ParsedWorkbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    const cleaned = await stripXlsxComments(toNodeBuffer(buffer));
    // exceljs Buffer typing lags Node 22+ Buffer generics
    await workbook.xlsx.load(cleaned as unknown as ExcelJS.Buffer);
  } catch (cause) {
    throw new AppError({
      userMessage: messages.error.workbookInvalid,
      code: "import.workbook_invalid",
      status: 400,
      cause,
    });
  }

  const sheets: WorkbookSheetRows[] = [];

  for (const worksheet of workbook.worksheets) {
    const name = worksheet.name?.trim() || "";
    if (!name) continue;

    const headerRow = worksheet.getRow(1);
    const headers: string[] = [];
    const headerIndex: Array<string | null> = [];

    headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const header = normalizeHeader(cell.value);
      headerIndex[colNumber] = header;
      if (header && !headers.includes(header)) {
        headers.push(header);
      }
    });

    if (headers.length === 0) continue;

    const rows: WorkbookSheetRows["rows"] = [];
    const rowCount = worksheet.rowCount ?? 0;

    for (let r = 2; r <= rowCount; r += 1) {
      const excelRow = worksheet.getRow(r);
      const values: Record<string, unknown> = {};
      let any = false;

      for (let c = 1; c < headerIndex.length; c += 1) {
        const header = headerIndex[c];
        if (!header) continue;
        const raw = excelRow.getCell(c).value;
        // exceljs rich text / formula results
        let value: unknown = raw;
        if (raw && typeof raw === "object" && "text" in raw) {
          value = (raw as { text?: unknown }).text;
        } else if (raw && typeof raw === "object" && "result" in raw) {
          value = (raw as { result?: unknown }).result;
        } else if (raw && typeof raw === "object" && "richText" in raw) {
          const parts = (raw as { richText?: Array<{ text?: string }> }).richText;
          value = (parts ?? []).map((p) => p.text ?? "").join("");
        }
        if (cellText(value) != null) any = true;
        // First header wins if duplicates
        if (!(header in values)) {
          values[header] = value;
        }
      }

      if (!any || isRowEmpty(values)) continue;
      rows.push({ sheet_row: r, values });
    }

    if (rows.length === 0) continue;
    sheets.push({ name, headers, rows });
  }

  return { sheets };
}

/** Find a sheet by exact name (case-insensitive). */
export function findWorkbookSheet(
  workbook: ParsedWorkbook,
  sheetName: string,
): WorkbookSheetRows | null {
  const needle = sheetName.trim().toLowerCase();
  return (
    workbook.sheets.find((s) => s.name.trim().toLowerCase() === needle) ?? null
  );
}

/** True when every required header is present (lowercase). */
export function sheetHasHeaders(
  sheet: WorkbookSheetRows,
  required: readonly string[],
): boolean {
  const set = new Set(sheet.headers.map((h) => h.toLowerCase()));
  return required.every((h) => set.has(h.toLowerCase()));
}

/**
 * Infer Atlas / Rates / Clients from sheet names.
 * Clients: Families + Clients tabs. Rates: Contracts/etc. Else Hotels → Atlas.
 */
export function detectImportWorkbookKind(
  workbook: ParsedWorkbook,
): "atlas_kb" | "rates" | "clients" {
  const names = new Set(
    workbook.sheets.map((sheet) => sheet.name.trim().toLowerCase()),
  );
  if (names.has("families") && names.has("clients")) {
    return "clients";
  }
  if (
    names.has("contracts") ||
    names.has("supplier_codes") ||
    names.has("extras_and_terms") ||
    names.has("rate_perks")
  ) {
    return "rates";
  }
  if (names.has("rates") && !names.has("hotels")) {
    return "rates";
  }
  return "atlas_kb";
}
