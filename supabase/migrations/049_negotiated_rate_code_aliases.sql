-- =============================================================================
-- 049: Programme aliases on public.negotiated_rate_codes
-- =============================================================================
-- rate_programs matching uses stored label, code, and aliases.
-- Alias values are loaded from this table only. Do not hardcode programme
-- names in application code.
--
-- Data fill (aliases / live codes) is a later migration, after ops supplies
-- the programme list.
-- =============================================================================

ALTER TABLE public.negotiated_rate_codes
  ADD COLUMN IF NOT EXISTS aliases jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'negotiated_rate_codes_aliases_is_array'
  ) THEN
    ALTER TABLE public.negotiated_rate_codes
      ADD CONSTRAINT negotiated_rate_codes_aliases_is_array
      CHECK (jsonb_typeof(aliases) = 'array');
  END IF;
END $$;

COMMENT ON COLUMN public.negotiated_rate_codes.aliases IS
  'Caller names that map to this programme (old-connector keys, short names, display variants). Matching uses label, code, and these aliases.';
