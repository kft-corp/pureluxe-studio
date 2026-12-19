-- =============================================================================
-- 053: Auto-email hotels whose partner programme rate is missing in Sabre
-- =============================================================================
-- First programme: Serandipians (Sabre rate access code V2M) for our PCC.
--
-- Flow (see packages/rates/src/outreach):
--   1. A live Sabre shop finds public rates for a mapped hotel, the negotiated
--      shop asked for V2M and Sabre answered cleanly, and no V2M rate came back.
--   2. The hotel is a Serandipians (Traveller Made) partner in Atlas KB.
--   3. One row lands in rate_programme_misses (every confirmed miss).
--   4. At most one email per hotel per programme per dedupe window (30 days)
--      goes to the hotel's Property Contacts, cc the rates team. Every attempt
--      is logged in rate_programme_outreach.
--
-- Kill switch: company_settings.rate_programme_outreach.enabled = false
--   (or env RATE_OUTREACH_DISABLED=1). Misses are still logged when off.
-- Only a production Sabre config whose PCC matches ever sends email.
-- Re-running this file is safe.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. rate_programme_misses — every confirmed "programme rate not loaded"
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_programme_misses (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_code    text NOT NULL,
  programme_label   text NOT NULL,
  property_id       uuid NOT NULL REFERENCES public.properties (id) ON DELETE CASCADE,
  kb_entity_id      uuid REFERENCES public.kb_entities (id) ON DELETE SET NULL,
  hotel_name        text NOT NULL,
  sabre_hotel_code  text NOT NULL,
  pcc               text NOT NULL,
  check_in          date NOT NULL,
  check_out         date NOT NULL,
  public_rate_count integer NOT NULL DEFAULT 0,
  outreach_id       uuid,
  created_at        timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.rate_programme_misses IS
  'Live Sabre shops where a partner programme hotel showed public rates but no programme rate (e.g. Serandipians V2M not loaded for our PCC).';

CREATE INDEX IF NOT EXISTS rate_programme_misses_property_idx
  ON public.rate_programme_misses (programme_code, property_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. rate_programme_outreach_state — one row per (programme, hotel) for dedupe
-- -----------------------------------------------------------------------------
-- Claimed with a conditional UPDATE so two searches at the same moment can
-- never both send.
CREATE TABLE IF NOT EXISTS public.rate_programme_outreach_state (
  programme_code   text NOT NULL,
  property_id      uuid NOT NULL REFERENCES public.properties (id) ON DELETE CASCADE,
  last_claimed_at  timestamptz NOT NULL DEFAULT 'epoch'::timestamptz,
  last_sent_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (programme_code, property_id)
);

COMMENT ON TABLE public.rate_programme_outreach_state IS
  'Dedupe for programme-rate outreach: at most one email per hotel per programme per window.';

DROP TRIGGER IF EXISTS rate_programme_outreach_state_set_updated_at
  ON public.rate_programme_outreach_state;
CREATE TRIGGER rate_programme_outreach_state_set_updated_at
  BEFORE UPDATE ON public.rate_programme_outreach_state
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. rate_programme_outreach — log of every send attempt / skip
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_programme_outreach (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_code   text NOT NULL,
  property_id      uuid NOT NULL REFERENCES public.properties (id) ON DELETE CASCADE,
  hotel_name       text NOT NULL,
  status           text NOT NULL,
  to_emails        text[] NOT NULL DEFAULT '{}'::text[],
  cc_emails        text[] NOT NULL DEFAULT '{}'::text[],
  subject          text,
  body             text,
  provider_id      text,
  error            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz,

  CONSTRAINT rate_programme_outreach_status_check
    CHECK (status IN ('sent', 'failed', 'skipped_no_contact', 'skipped_not_configured'))
);

COMMENT ON TABLE public.rate_programme_outreach IS
  'Send log for programme-rate outreach emails to hotels (one row per attempt).';

CREATE INDEX IF NOT EXISTS rate_programme_outreach_property_idx
  ON public.rate_programme_outreach (programme_code, property_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. RLS — service role only (same as other Rate Layer ops tables)
-- -----------------------------------------------------------------------------
ALTER TABLE public.rate_programme_misses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_programme_outreach_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_programme_outreach ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 5. Settings row (kill switch + which programmes to chase)
-- -----------------------------------------------------------------------------
-- PCC, IATA and cc addresses are deliberately not in this (public) repo.
-- Set them in env (SABRE_PCC, RATE_OUTREACH_IATA, RATE_OUTREACH_CC) or add
-- "pcc", "iata", "cc" keys to this row in the database.
INSERT INTO public.company_settings (key, value)
VALUES (
  'rate_programme_outreach',
  '{
    "enabled": true,
    "dedupe_days": 30,
    "programmes": ["V2M"]
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;
