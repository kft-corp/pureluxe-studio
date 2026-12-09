import {
  AppError,
  commonMessages,
  hasPermission,
  importWorkbookKindSchema,
  type ImportWorkbookKind,
} from "@pureluxe/shared";

/** Write permission for Atlas/Rates vs Clients workbooks. */
export function importWritePermissionForKind(
  kind: ImportWorkbookKind,
): "knowledge.write" | "clients.write" {
  return kind === "clients" ? "clients.write" : "knowledge.write";
}

function parseWorkbookKind(kind: string | null | undefined): ImportWorkbookKind {
  const parsed = importWorkbookKindSchema.safeParse(kind);
  if (!parsed.success) {
    throw new AppError({
      userMessage: commonMessages.error.forbidden,
      code: "import.workbook_kind_unknown",
      status: 400,
    });
  }
  return parsed.data;
}

/**
 * Atlas/Rates need knowledge.write; Clients need clients.write.
 * knowledge.write may also apply Clients (ops / desk lead).
 */
export function assertImportWritePermission(
  permissions: string[] | undefined,
  kind: string | null | undefined,
): void {
  const workbookKind = parseWorkbookKind(kind);

  const perms = permissions ?? [];

  if (workbookKind === "clients") {
    if (
      hasPermission(perms, "clients.write") ||
      hasPermission(perms, "knowledge.write")
    ) {
      return;
    }
  } else if (hasPermission(perms, "knowledge.write")) {
    return;
  }

  throw new AppError({
    userMessage: commonMessages.error.forbidden,
    code: "auth.forbidden",
    status: 403,
  });
}
