-- =============================================================================
-- 063_booking_quote_rate_ref_unique.sql
-- One live booking per quoted room. booking_record checks first, then writes;
-- this index stops two writes at the same instant from both succeeding.
-- Additive: run this BEFORE deploying the code that records quote bookings,
-- after 061. Safe to re-run.
-- Depends on: 013, 014, 061.
-- =============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS bookings_live_quote_rate_ref_uidx
  ON public.bookings (trip_id, ((service_details ->> 'quote_rate_ref')))
  WHERE trip_id IS NOT NULL
    AND deleted_at IS NULL
    AND is_demo = false
    AND status IN ('pending', 'on_hold', 'confirmed', 'completed')
    AND service_details ->> 'quote_rate_ref' IS NOT NULL;

COMMENT ON INDEX public.bookings_live_quote_rate_ref_uidx IS
  'One live hotel booking per saved-quote room on a trip.';
