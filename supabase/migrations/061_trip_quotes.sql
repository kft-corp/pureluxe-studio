-- =============================================================================
-- 061_trip_quotes.sql
-- The quote Claude builds, saved as data. One row per save; a row is never
-- edited, so every earlier version stays readable.
-- Also keeps the supplier's answer to the last price check on each ticket, so
-- a saved quote records the terms that were confirmed, not only the search.
-- Additive: run this BEFORE deploying the code that uses it, after 060.
-- Depends on: 001 (team_members), 012 (trips), 054, 060. Safe to re-run.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.trip_quotes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id       uuid NOT NULL REFERENCES public.trips (id) ON DELETE CASCADE,
  version       integer NOT NULL,
  quote         jsonb NOT NULL,
  rates         jsonb NOT NULL,
  saved_by_id   uuid REFERENCES public.team_members (id) ON DELETE SET NULL,
  sent_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT trip_quotes_version_positive CHECK (version >= 1),
  CONSTRAINT trip_quotes_quote_object CHECK (jsonb_typeof(quote) = 'object'),
  CONSTRAINT trip_quotes_rates_array CHECK (jsonb_typeof(rates) = 'array'),
  CONSTRAINT trip_quotes_one_version UNIQUE (trip_id, version)
);

COMMENT ON TABLE public.trip_quotes IS
  'Quotes built by Claude and saved as data. One row per version. No PDF is stored.';
COMMENT ON COLUMN public.trip_quotes.quote IS
  'What the client sees: wording, dates, and client prices. Never cost, markup, or commission.';
COMMENT ON COLUMN public.trip_quotes.rates IS
  'Team only. The saved supplier rate behind each quoted room, with cost and markup. Copied here because rate_price_checks rows are deleted after 14 days.';
COMMENT ON COLUMN public.trip_quotes.sent_at IS
  'When the advisor said this version went to the client.';

ALTER TABLE public.trip_quotes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_quotes TO service_role;

ALTER TABLE public.rate_price_checks
  ADD COLUMN IF NOT EXISTS price_check jsonb;

COMMENT ON COLUMN public.rate_price_checks.price_check IS
  'What the supplier confirmed at the last price check: terms, and each room when rooms have different guests. Server-side only.';
