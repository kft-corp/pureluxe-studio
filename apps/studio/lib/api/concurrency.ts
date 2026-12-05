/**
 * Optimistic concurrency for Studio writes.
 * Send a custom header: Vercel edge evaluates If-Unmodified-Since and can
 * rewrite a successful PATCH into its own 412 PRECONDITION_FAILED page.
 */
export const IF_UNMODIFIED_SINCE_HEADER = "X-If-Unmodified-Since";

/** Read the Studio concurrency stamp. Accept the old header during rollout. */
export function readIfUnmodifiedSince(request: Request): string | null {
  return (
    request.headers.get(IF_UNMODIFIED_SINCE_HEADER) ??
    request.headers.get("If-Unmodified-Since")
  );
}
