/**
 * Destructive import warnings — Preview must show these prominently.
 * (Replace-by-parent / rebuild-by-contract — not soft notes.)
 */
const REPLACE_WARN_CODES = new Set([
  "contacts_replace_by_hotel",
  "extras_terms_replace",
]);

/** True when Apply will replace existing child data for a parent key. */
export function isImportReplaceWarnCode(code: string): boolean {
  return REPLACE_WARN_CODES.has(code);
}
