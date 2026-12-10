-- =============================================================================
-- 047: Explicit Sabre connectivity status on public.properties
-- =============================================================================
-- Distinguishes:
--   - 'unchecked'    : never checked against Sabre yet (try live discovery)
--   - 'mapped'       : has a verified Sabre code in property_supplier_codes
--   - 'not_on_sabre' : confirmed off-Sabre / direct-only (skip Sabre API calls)
--
-- Never store fake sentinel strings in property_supplier_codes.
-- =============================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS sabre_status text NOT NULL DEFAULT 'unchecked',
  ADD COLUMN IF NOT EXISTS sabre_checked_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'properties_sabre_status_check'
  ) THEN
    ALTER TABLE public.properties
      ADD CONSTRAINT properties_sabre_status_check
      CHECK (sabre_status IN ('unchecked', 'mapped', 'not_on_sabre'));
  END IF;
END $$;

COMMENT ON COLUMN public.properties.sabre_status IS
  'Sabre connectivity status: unchecked | mapped | not_on_sabre. Avoids fake codes in property_supplier_codes.';

COMMENT ON COLUMN public.properties.sabre_checked_at IS
  'Timestamp when Sabre availability/mapping was last verified.';

-- Backfill 'mapped' for properties that already have an active Sabre supplier code.
UPDATE public.properties p
SET
  sabre_status = 'mapped',
  sabre_checked_at = COALESCE(p.sabre_checked_at, now())
WHERE p.sabre_status = 'unchecked'
  AND EXISTS (
    SELECT 1
    FROM public.property_supplier_codes c
    WHERE c.property_id = p.id
      AND c.supplier_key = 'sabre'
      AND c.active = true
  );

CREATE INDEX IF NOT EXISTS properties_sabre_not_on_sabre_idx
  ON public.properties (sabre_status)
  WHERE sabre_status = 'not_on_sabre' AND active = true;
