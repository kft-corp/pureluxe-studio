import {
  columnForImportIssueCode,
  type ImportIssueLevel,
  type ImportRowIssue,
} from "@pureluxe/shared";

type MakeImportIssueInput = {
  sheet: string;
  row: number;
  code: string;
  message: string;
  level: ImportIssueLevel;
  external_key?: string | null;
  column?: string | null;
};

/** Build a row issue; fills `column` from code map when not provided. */
export function makeImportIssue(input: MakeImportIssueInput): ImportRowIssue {
  const column =
    input.column?.trim() ||
    columnForImportIssueCode(input.code) ||
    null;
  return {
    sheet: input.sheet,
    row: input.row,
    external_key: input.external_key ?? null,
    column,
    code: input.code,
    message: input.message,
    level: input.level,
  };
}
