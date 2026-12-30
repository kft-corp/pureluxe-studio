-- =============================================================================
-- 062_property_live_rates.sql
-- A per-hotel setting for live rates. Off means Studio never searches or
-- price-checks the hotel on Sabre: only its contracted or pasted rates are used.
-- Replaces the hotel name written into the code for Waldorf Astoria Maldives.
-- Additive: run this BEFORE deploying the code that reads it, after 061.
-- Depends on: 011, 021 (aliases). Safe to re-run, but a re-run switches the
-- hotel below off again if someone has switched it back on.
-- =============================================================================

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS live_rates_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.properties.live_rates_enabled IS
  'False: never search or price-check this hotel on Sabre. Availability is confirmed with the hotel.';

-- The hotel the code used to name. The aliases keep both spellings recognised
-- when a live search returns the hotel by name only.
UPDATE public.properties
SET
  live_rates_enabled = false,
  aliases = ARRAY(
    SELECT DISTINCT alias
    FROM unnest(
      coalesce(aliases, '{}'::text[])
        || ARRAY['Waldorf Astoria Maldives', 'Waldorf Astoria Ithaafushi']
    ) AS alias
  )
WHERE lower(name) LIKE '%waldorf astoria maldives%'
   OR lower(name) LIKE '%waldorf astoria ithaafushi%';
