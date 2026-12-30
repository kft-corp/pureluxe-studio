-- =============================================================================
-- 057_rate_price_checks_stay_and_type.sql
-- Stay link and pricing type on MCP price-check tickets.
-- Both columns are nullable for research tickets and rows saved earlier.
-- Depends on: 054 (rate_price_checks), 012 (trip_legs).
-- Apply before deploying code that selects these columns.
-- Safe to re-run.
-- =============================================================================

ALTER TABLE public.rate_price_checks
  ADD COLUMN IF NOT EXISTS stay_leg_id uuid
    REFERENCES public.trip_legs (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rate_type text;

ALTER TABLE public.rate_price_checks
  DROP CONSTRAINT IF EXISTS rate_price_checks_rate_type_valid;

ALTER TABLE public.rate_price_checks
  ADD CONSTRAINT rate_price_checks_rate_type_valid
    CHECK (rate_type IS NULL OR rate_type IN ('net', 'commissionable'));

COMMENT ON COLUMN public.rate_price_checks.stay_leg_id IS
  'Trip stay this rate was shopped for. Null for research shops, unmatched stays, or a removed stay.';
COMMENT ON COLUMN public.rate_price_checks.rate_type IS
  'net needs markup or a stated sell. commissionable sells at the published rate unless markup is asked.';

CREATE INDEX IF NOT EXISTS rate_price_checks_stay_leg_idx
  ON public.rate_price_checks (stay_leg_id)
  WHERE stay_leg_id IS NOT NULL;
