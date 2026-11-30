/**
 * Optional import notices that should not scare admins
 * (Preview stays "Ready", not "Ready with warnings").
 */
const SOFT_NOTE_CODES = new Set([
  "advisor_take_skipped",
  "property_report_author_unresolved",
  "property_report_travel_date_ignored",
  "property_report_visibility_blank_preserved",
  "property_report_visibility_collapsed",
  "room_rename_orphan",
  "partner_perk_label_orphan",
  "nearby_poi_rename_orphan",
  "consortia_active_false_deletes",
  "kb_verified_gated",
  "media_room_blank_preserved",
  "thin_property_created",
  "rates_thin_property_created",
  "rates_room_unmatched",
  "rate_perk_room_unmatched",
  "rates_perk_room_unmatched",
  "rate_addon_rename_orphan",
  "rate_offer_rename_orphan",
  "rate_perk_label_orphan",
  "rates_forbidden_join_ignored",
]);

/** True when this issue is informational only (city still imports, etc.). */
export function isImportSoftNoteCode(code: string): boolean {
  return SOFT_NOTE_CODES.has(code);
}
