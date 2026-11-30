import type { ImportRowIssue } from "@pureluxe/shared";
import { resolveImportIssueColumn } from "@pureluxe/shared";

const ISSUES_CSV_HEADER = [
  "sheet",
  "row",
  "level",
  "column",
  "code",
  "message",
  "external_key",
] as const;

function csvCell(value: string | number | null | undefined): string {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV text for import row issues. */
export function buildImportIssuesCsv(issues: ImportRowIssue[]): string {
  const rows = issues.map((issue) =>
    [
      issue.sheet,
      issue.row,
      issue.level,
      resolveImportIssueColumn(issue),
      issue.code,
      issue.message,
      issue.external_key,
    ]
      .map(csvCell)
      .join(","),
  );
  return [ISSUES_CSV_HEADER.join(","), ...rows].join("\r\n");
}

/** Client-side download of import issues as a CSV file. */
export function downloadImportIssuesCsv(
  issues: ImportRowIssue[],
  fileName = "import-issues.csv",
): void {
  const blob = new Blob(["\uFEFF", buildImportIssuesCsv(issues)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
