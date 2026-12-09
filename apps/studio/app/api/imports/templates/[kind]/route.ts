import {
  AppError,
  importMessages,
  importWorkbookKindSchema,
} from "@pureluxe/shared";

import { apiFromError } from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth/require-api-permission";
import { readImportWorkbookTemplate } from "@/lib/imports/download-template";

type RouteContext = {
  params: Promise<{ kind: string }>;
};

/** Download founder Excel templates (Atlas + Rates + Clients). */
export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireApiAnyPermission(
      "knowledge.read",
      "knowledge.write",
      "clients.read",
      "clients.write",
    );
    const { kind: rawKind } = await context.params;
    const parsed = importWorkbookKindSchema.safeParse(rawKind);
    if (!parsed.success) {
      throw new AppError({
        userMessage: importMessages.error.templateKindInvalid,
        code: "import.template_kind_invalid",
        status: 400,
      });
    }

    const { fileName, bytes, contentType } =
      await readImportWorkbookTemplate(parsed.data);

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (cause) {
    return apiFromError(cause);
  }
}
