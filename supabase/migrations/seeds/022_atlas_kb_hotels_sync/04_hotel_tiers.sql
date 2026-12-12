-- =============================================================================
-- STEP 4 of 5: Upsert kb_hotel_details.luxury_band (28 tiered hotels)
-- Run after Step 3. Fills missing Tier 1 / Tier 2 / Tier 3 without overwriting
-- already-curated DB tiers.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _atlas_hotels_stage (
  external_key  text NOT NULL PRIMARY KEY,
  country_code  text NOT NULL,
  city_name     text,
  hotel_name    text NOT NULL,
  brand         text,
  aliases       text[] NOT NULL DEFAULT ARRAY[]::text[],
  source_name   text NOT NULL,
  kb_tier       text NOT NULL,
  luxury_band   text,
  sabre_code    text,
  sabre_status  text,
  sabre_notes   text,
  placeholder   boolean NOT NULL DEFAULT false,
  not_yet_open  boolean NOT NULL DEFAULT false
) ON COMMIT DROP;

INSERT INTO _atlas_hotels_stage (
  external_key, country_code, city_name, hotel_name, brand, aliases,
  source_name, kb_tier, luxury_band, sabre_code, sabre_status, sabre_notes,
  placeholder, not_yet_open
) VALUES
  ('niyama-private-islands', 'MV', NULL, 'Niyama Private Islands', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 2', NULL, NULL, NULL, false, false),
  ('six-senses-kanuhura', 'MV', NULL, 'Six Senses Kanuhura', 'Six Senses', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('six-senses-laamu', 'MV', NULL, 'Six Senses Laamu', 'Six Senses', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('velaa-private-island', 'MV', NULL, 'Velaa Private Island', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 1', NULL, NULL, NULL, false, false),
  ('amilla-maldives', 'MV', 'Baa Atoll', 'Amilla Maldives', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('four-seasons-maldives-at-landaa-giraavaru', 'MV', 'Baa Atoll', 'Four Seasons — Maldives at Landaa Giraavaru', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', 'Tier 1', NULL, NULL, NULL, false, false),
  ('four-seasons-maldives-private-island-voavah-at-baa-atoll', 'MV', 'Baa Atoll', 'Four Seasons — Maldives Private Island Voavah at Baa Atoll', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', 'Tier 1', NULL, NULL, NULL, false, false),
  ('baglioni-maldives-luxury-all-inclusive', 'MV', 'Dhaalu Atoll', 'Baglioni Maldives Luxury All-Inclusive', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_scraped', 'Tier 3', NULL, NULL, NULL, false, false),
  ('finolhu-a-seaside-collection-resort', 'MV', 'Kanufushi Island', 'Finolhu, a Seaside Collection Resort', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('como-maalifushi', 'MV', 'Maalefushi', 'COMO Maalifushi', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 2', NULL, NULL, NULL, false, false),
  ('alila-kothaifaru-maldives', 'MV', 'Maldives', 'Alila Kothaifaru Maldives', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('jumeirah-olhahali-island-maldives', 'MV', 'Maldives', 'Jumeirah Olhahali Island Maldives', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 2', NULL, NULL, NULL, false, false),
  ('mandarin-oriental-maldives', 'MV', 'Maldives', 'Mandarin Oriental, Maldives', 'Mandarin Oriental', ARRAY[]::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_scraped', 'Tier 2', NULL, NULL, NULL, false, false),
  ('sirru-fen-fushi-private-lagoon', 'MV', 'Noonu Atoll', 'Sirru Fen Fushi Private Lagoon', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_scraped', 'Tier 3', NULL, NULL, NULL, false, false),
  ('cheval-blanc-randheli', 'MV', 'Noonu Atoll Randheli Island', 'Cheval Blanc Randheli', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 1', NULL, NULL, NULL, false, false),
  ('constance-halaveli-maldives', 'MV', 'North Malé Atoll', 'Constance Halaveli Maldives', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_scraped', 'Tier 3', NULL, NULL, NULL, false, false),
  ('four-seasons-maldives-at-kuda-huraa', 'MV', 'North Malé Atoll', 'Four Seasons — Maldives at Kuda Huraa', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('gili-lankanfushi', 'MV', 'North Malé Atoll', 'Gili Lankanfushi', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('one-only-reethi-rah', 'MV', 'North Malé Atoll', 'One&Only Reethi Rah', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 2', NULL, NULL, NULL, false, false),
  ('patina-maldives-fari-islands', 'MV', 'North Malé Atoll', 'Patina Maldives, Fari Islands', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 2', NULL, NULL, NULL, false, false),
  ('emerald-faarufushi-resort-spa', 'MV', 'Raa Atoll', 'Emerald Faarufushi Resort & Spa', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_scraped', 'Tier 3', NULL, NULL, NULL, false, false),
  ('emerald-maldives-resort-spa', 'MV', 'Raa Atoll', 'Emerald Maldives Resort & Spa', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_scraped', 'Tier 3', NULL, NULL, NULL, false, false),
  ('intercontinental-maldives-maamunagau-resort', 'MV', 'Raa Atoll', 'InterContinental Maldives Maamunagau Resort', 'InterContinental', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('joali-maldives', 'MV', 'Raa Atoll', 'Joali Maldives', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 1', '322074', 'mapped', 'Code verified in Sabre content (SynXis, YX). No rooms or rates returned for 8-12 Dec 2026, 2 adults.', false, false),
  ('conrad-maldives-rangali-island', 'MV', 'Rangali', 'Conrad Maldives Rangali Island', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 2', NULL, NULL, NULL, false, false),
  ('taj-exotica-resort-spa', 'MV', 'South Male Atoll', 'Taj Exotica Resort & Spa', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 3', NULL, NULL, NULL, false, false),
  ('waldorf-astoria-maldives', 'MV', 'South Malé Atoll, Ithaafushi', 'Waldorf Astoria Maldives', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 1', NULL, NULL, NULL, false, false),
  ('the-nautilus-maldives', 'MV', 'Thiladoo Island', 'The Nautilus Maldives', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 1', NULL, NULL, NULL, false, false);

-- 6. Upsert kb_hotel_details.luxury_band (Tier 1 / Tier 2 / Tier 3)
--    Fills missing luxury_band without overwriting already-curated DB tiers.
-- -----------------------------------------------------------------------------
INSERT INTO public.kb_hotel_details (entity_id, luxury_band)
SELECT DISTINCT ON (e.id)
  e.id,
  s.luxury_band
FROM _atlas_hotels_stage s
JOIN public.kb_countries co ON co.country_code = s.country_code
JOIN public.kb_entities e
  ON e.entity_type = 'hotel'
 AND (e.external_key = s.external_key OR (e.country_id = co.id AND lower(trim(e.name)) = lower(trim(s.hotel_name))))
WHERE s.luxury_band IS NOT NULL
ON CONFLICT (entity_id) DO UPDATE
SET
  luxury_band = COALESCE(public.kb_hotel_details.luxury_band, EXCLUDED.luxury_band),
  updated_at = now();

-- -----------------------------------------------------------------------------

COMMIT;

-- Verification (run after COMMIT):
SELECT luxury_band, count(*) AS hotels
FROM public.kb_hotel_details
WHERE luxury_band IS NOT NULL
GROUP BY luxury_band
ORDER BY luxury_band;
