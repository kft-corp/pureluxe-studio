-- =============================================================================
-- 060_rate_price_checks_full_rate.sql
-- Keep the whole rate on each rates_search ticket, so quote_add_options can add
-- a room by rate_ref without a second search or any name matching.
-- Additive and nullable: run this BEFORE deploying the code that writes it.
-- Numbered 060 to leave room for migrations already in progress.
-- Depends on: 054. Safe to re-run.
-- =============================================================================

ALTER TABLE public.rate_price_checks
  ADD COLUMN IF NOT EXISTS rate_option jsonb,
  ADD COLUMN IF NOT EXISTS supplier_rate jsonb;

COMMENT ON COLUMN public.rate_price_checks.rate_option IS
  'The full rate as Studio priced it: room, plan, meal, benefits, terms, cost, keys. Server-side only.';
COMMENT ON COLUMN public.rate_price_checks.supplier_rate IS
  'The supplier rate row exactly as sent. An array when one rate covers rooms with different guests. Null for contracted rates. Never returned to the host.';
