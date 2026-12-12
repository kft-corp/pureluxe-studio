-- =============================================================================
-- STEP 5 of 5: Properties & Sabre Supplier Codes (75 Sabre-tagged hotels)
-- Run after Step 3/4.
-- Safety: NEVER overwrites existing DB Sabre codes (ON CONFLICT DO NOTHING).
-- One active Sabre code maps to one property. Duplicate Excel codes keep the
-- verified hotel; the other hotel is left without that code.
-- Unbookable / unverified Excel rows are NOT marked 'mapped'.
--
-- Sabre review log (17 items — existing DB codes preserved):
--   * KEEP_DB_CODE: 45 Park Lane (GB) — DB=100011756, Excel=11921
--   * KEEP_DB_CODE: Anantara Layan Phuket Resort (TH) — DB=100077110, Excel=215663
--   * KEEP_DB_CODE: Banyan Tree Phuket (TH) — DB=100046414, Excel=177
--   * KEEP_DB_CODE: Birkenhead House (ZA) — DB=100055576, Excel=601171
--   * KEEP_DB_CODE: Capella Shanghai (CN) — DB=100196126, Excel=313319
--   * KEEP_DB_CODE: Capitol Hotel Tokyu (JP) — DB=100003936, Excel=10518
--   * KEEP_DB_CODE: Dusit Thani Kyoto (JP) — DB=102492987, Excel=603856
--   * KEEP_DB_CODE: Hotel Sacher Salzburg (AT) — DB=100358406, Excel=4720
--   * KEEP_DB_CODE: Hotel Sacher Wien (AT) — DB=100180346, Excel=30068
--   * KEEP_DB_CODE: Joali Maldives (MV) — DB=100125669, Excel=322074
--   * KEEP_DB_CODE: La Residence (ZA) — DB=100055580, Excel=285945
--   * KEEP_DB_CODE: Mandarin Oriental Mayfair, London (GB) — DB=102328255, Excel=396892
--   * KEEP_DB_CODE: The Chancery Rosewood (GB) — DB=102865897, Excel=612824
--   * KEEP_DB_CODE: The Dorchester (GB) — DB=100124602, Excel=25400
--   * KEEP_DB_MAPPED: Amanpuri (TH) — DB=100036910 (mapped), Excel=Not on Sabre
--   * SKIP_UNCONFIRMED: Babylonstoren (ZA) — left unchecked (sheet says unverified / no rooms)
--   * SKIP_UNCONFIRMED: The Peninsula Bangkok (TH) — left unchecked (sheet says unverified / no rooms)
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
  ('hotel-sacher-salzburg', 'AT', 'Salzburg', 'Hotel Sacher Salzburg', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_scraped', NULL, '4720', 'mapped', NULL, false, false),
  ('rosewood-schloss-fuschl', 'AT', 'Salzburg', 'Rosewood Schloss Fuschl', 'Rosewood', ARRAY[]::text[], 'Rosewood Hotels & Resorts — Wikipedia (brand''s own site returned only navigation content)', 'kb_verified', NULL, '606217', 'mapped', NULL, false, false),
  ('hotel-sacher-wien', 'AT', 'Vienna', 'Hotel Sacher Wien', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_verified', NULL, '30068', 'mapped', NULL, false, false),
  ('palais-coburg', 'AT', 'Vienna', 'Palais Coburg', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_verified', NULL, '5097', 'mapped', NULL, false, false),
  ('rosewood-vienna', 'AT', 'Vienna', 'Rosewood Vienna', 'Rosewood', ARRAY[]::text[], 'Rosewood Hotels & Resorts — Wikipedia (brand''s own site returned only navigation content)', 'kb_verified', NULL, '396295', 'mapped', NULL, false, false),
  ('intercontinental-fuzhou', 'CN', NULL, 'InterContinental Fuzhou', 'InterContinental', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', NULL, '218622', 'mapped', 'Not returned by city search; prices by code. No IHG programme rate returned for 28-30 Dec 2026', false, false),
  ('mandarin-oriental-qianmen-beijing', 'CN', 'Beijing', 'Mandarin Oriental Qianmen, Beijing', 'Mandarin Oriental', ARRAY[]::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_verified', NULL, '608850', 'mapped', 'MO Fan Club rates loaded; commission 15%', false, false),
  ('mandarin-oriental-wangfujing-beijing', 'CN', 'Beijing', 'Mandarin Oriental Wangfujing, Beijing', 'Mandarin Oriental', ARRAY[]::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_scraped', NULL, '320144', 'mapped', 'MO Fan Club rates loaded; commission 15%', false, false),
  ('regent-beijing', 'CN', 'Beijing', 'Regent Beijing', 'Regent', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', NULL, '75072', 'mapped', 'IHG Destined rate loaded', false, false),
  ('rosewood-beijing', 'CN', 'Beijing', 'Rosewood Beijing', 'Rosewood', ARRAY[]::text[], 'Rosewood Hotels & Resorts — Wikipedia (brand''s own site returned only navigation content)', 'kb_scraped', NULL, '187765', 'mapped', 'Rosewood Elite rates loaded; commission 15%', false, false),
  ('lakeside-hotel-fuzhou', 'CN', 'Fuzhou', 'Lakeside Hotel Fuzhou', NULL, ARRAY[]::text[], 'Sabre search', 'kb_scraped', NULL, '57483', 'mapped', 'Listed in Sabre as Lakeside International Hotel; prices by code; public rates only', false, false),
  ('shangri-la-fuzhou', 'CN', 'Fuzhou', 'Shangri-La Fuzhou', 'Shangri-La', ARRAY[]::text[], 'Sabre search', 'kb_scraped', NULL, '34570', 'mapped', 'Not returned by city search; prices by code. No Luxury Circle rate returned for 28-30 Dec 2026', false, false),
  ('sheraton-fuzhou-hotel', 'CN', 'Fuzhou', 'Sheraton Fuzhou Hotel', 'Sheraton', ARRAY[]::text[], 'Sabre search', 'kb_scraped', NULL, '154860', 'mapped', 'Public rates only', false, false),
  ('bulgari-hotel-shanghai', 'CN', 'Shanghai', 'Bulgari Hotel Shanghai', 'Bulgari', ARRAY[]::text[], 'Sabre search', 'kb_scraped', NULL, '321355', 'mapped', 'Public rates only', false, false),
  ('capella-shanghai', 'CN', 'Shanghai', 'Capella Shanghai', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', NULL, '313319', 'mapped', 'Public rates only; Serandipians code returned no programme rate for 23-28 Dec 2026', false, false),
  ('pudong-shangri-la-shanghai', 'CN', 'Shanghai', 'Pudong Shangri-La, Shanghai', 'Shangri-La', ARRAY[]::text[], 'Shangri-La Luxury Circle partner directory (user-uploaded; shangrila_hotels_contacts.csv)', 'kb_verified', NULL, '43643', 'mapped', 'Luxury Circle rates loaded; commission 10%', false, false),
  ('regent-shanghai-on-the-bund', 'CN', 'Shanghai', 'Regent Shanghai on the Bund', 'Regent', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', NULL, '604387', 'mapped', 'IHG Destined rates loaded', false, false),
  ('the-peninsula-shanghai', 'CN', 'Shanghai', 'The Peninsula Shanghai', 'Peninsula', ARRAY[]::text[], 'Peninsula Hotels — Wikipedia (brand''s own site returned CLIENT_ERROR)', 'kb_verified', NULL, '110212', 'mapped', 'Priced via Peninsula programme for 23-28 Dec 2026', false, false),
  ('the-ritz-carlton-shanghai-pudong', 'CN', 'Shanghai', 'The Ritz-Carlton Shanghai, Pudong', 'Ritz-Carlton', ARRAY[]::text[], 'Sabre search', 'kb_scraped', NULL, '121424', 'mapped', 'Public rates only', false, false),
  ('the-st-regis-shanghai-on-the-bund', 'CN', 'Shanghai', 'The St. Regis Shanghai on the Bund', 'St. Regis', ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '601257', 'mapped', NULL, false, false),
  ('waldorf-astoria-shanghai-on-the-bund', 'CN', 'Shanghai', 'Waldorf Astoria Shanghai on the Bund', 'Waldorf Astoria', ARRAY[]::text[], 'Sabre search', 'kb_scraped', NULL, '115540', 'mapped', 'Hilton For Luxury rates loaded; commission 10%', false, false),
  ('fairmont-peace-hotel', 'CN', 'Shanghai Shi', 'Fairmont Peace Hotel', 'Fairmont', ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', NULL, '3926', 'mapped', 'Accor Preferred rates loaded; suites only for 23-28 Dec 2026; commission 15%', false, false),
  ('four-seasons-shenzhen', 'CN', 'Shenzhen', 'Four Seasons — Shenzhen', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', NULL, '171398', 'mapped', 'Four Seasons Preferred Partner rates loaded; commission 10%', false, false),
  ('futian-shangri-la-shenzhen', 'CN', 'Shenzhen', 'Futian Shangri-La, Shenzhen', 'Shangri-La', ARRAY[]::text[], 'Shangri-La Luxury Circle partner directory (user-uploaded; shangrila_hotels_contacts.csv)', 'kb_verified', NULL, '17847', 'mapped', 'Luxury Circle rates loaded; commission 10%', false, false),
  ('hilton-shenzhen-shekou-nanhai', 'CN', 'Shenzhen', 'Hilton Shenzhen Shekou Nanhai', 'Hilton', ARRAY[]::text[], 'Sabre search', 'kb_scraped', NULL, '168907', 'mapped', 'Hilton For Luxury code not accepted for 30 Dec-2 Jan; public rates only', false, false),
  ('mandarin-oriental-shenzhen', 'CN', 'Shenzhen', 'Mandarin Oriental, Shenzhen', 'Mandarin Oriental', ARRAY[]::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_scraped', NULL, '394896', 'mapped', 'Mandarin Oriental Fan Club rates loaded; commission 15%; family connecting room bookable on BED AND BREAKFAST rate', false, false),
  ('hotel-la-sivoli-re', 'FR', 'Courchevel', 'Hotel La Sivolière', NULL, ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '306555', 'mapped', NULL, false, false),
  ('sivoli-re-hotel-r-sidence', 'FR', 'Courchevel 1850', 'Sivolière Hotel & Résidence', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', NULL, '306555', 'mapped', NULL, false, false),
  ('45-park-lane', 'GB', 'London', '45 Park Lane', 'Dorchester Collection', ARRAY[]::text[], 'Dorchester Collection — dorchestercollection.com', 'kb_scraped', NULL, '11921', 'mapped', NULL, false, false),
  ('claridge-s', 'GB', 'London', 'Claridge''s', NULL, ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '48743', 'mapped', NULL, false, false),
  ('four-seasons-london-at-park-lane', 'GB', 'London', 'Four Seasons — London at Park Lane', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', NULL, '12010', 'mapped', NULL, false, false),
  ('four-seasons-london-at-tower-bridge', 'GB', 'London', 'Four Seasons — London at Tower Bridge', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', NULL, '307978', 'mapped', NULL, false, false),
  ('grosvenor-house-suites', 'GB', 'London', 'Grosvenor House Suites', 'Preferred Hotels', ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '148682', 'mapped', NULL, false, false),
  ('mandarin-oriental-hyde-park-london', 'GB', 'London', 'Mandarin Oriental Hyde Park, London', 'Mandarin Oriental', ARRAY[]::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_scraped', NULL, NULL, 'not_on_sabre', NULL, false, false),
  ('mandarin-oriental-mayfair-london', 'GB', 'London', 'Mandarin Oriental Mayfair, London', 'Mandarin Oriental', ARRAY[]::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_scraped', NULL, '396892', 'mapped', NULL, false, false),
  ('rosewood-london', 'GB', 'London', 'Rosewood London', 'Rosewood', ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '52399', 'mapped', NULL, false, false),
  ('the-chancery-rosewood', 'GB', 'London', 'The Chancery Rosewood', 'Rosewood', ARRAY[]::text[], 'Rosewood Hotels & Resorts — Wikipedia (brand''s own site returned only navigation content)', 'kb_scraped', NULL, '612824', 'mapped', NULL, false, false),
  ('the-dorchester', 'GB', 'London', 'The Dorchester', 'Dorchester Collection', ARRAY[]::text[], 'Dorchester Collection — dorchestercollection.com', 'kb_scraped', NULL, '25400', 'mapped', NULL, false, false),
  ('the-peninsula-london', 'GB', 'London', 'The Peninsula London', 'Peninsula', ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '396910', 'mapped', NULL, false, false),
  ('dusit-thani-kyoto', 'JP', 'Kyoto', 'Dusit Thani Kyoto', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', NULL, '603856', 'mapped', NULL, false, false),
  ('fauchon-l-hotel-kyoto', 'JP', 'Kyoto', 'FAUCHON L''Hotel Kyoto', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', NULL, '390630', 'mapped', NULL, false, false),
  ('bellustar-tokyo-a-pan-pacific-hotel', 'JP', 'Tokyo', 'BELLUSTAR TOKYO, A Pan Pacific Hotel', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', NULL, '600869', 'mapped', NULL, false, false),
  ('capitol-hotel-tokyu', 'JP', 'Tokyo', 'Capitol Hotel Tokyu', NULL, ARRAY[]::text[], 'PureLuxe Atlas KB — added by hand', 'kb_verified', NULL, '10518', 'mapped', NULL, false, false),
  ('four-seasons-tokyo-at-marunouchi', 'JP', 'Tokyo', 'Four Seasons — Tokyo at Marunouchi', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', NULL, '61110', 'mapped', 'Four Seasons Tokyo Marunouchi; priced May 2027 via four_seasons programme (JPY)', false, false),
  ('hyatt-regency-tokyo', 'JP', 'Tokyo', 'Hyatt Regency Tokyo', NULL, ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '7512', 'mapped', NULL, false, false),
  ('the-tokyo-edition-ginza', 'JP', 'Tokyo', 'The Tokyo Edition Ginza', NULL, ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '604652', 'mapped', NULL, false, false),
  ('joali-maldives', 'MV', 'Raa Atoll', 'Joali Maldives', NULL, ARRAY[]::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', 'Tier 1', '322074', 'mapped', 'Code verified in Sabre content (SynXis, YX). No rooms or rates returned for 8-12 Dec 2026, 2 adults.', false, false),
  ('mandarin-oriental-conservatorium-amsterdam', 'NL', 'Amsterdam', 'Mandarin Oriental Conservatorium, Amsterdam', 'Mandarin Oriental', ARRAY[]::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_verified', NULL, '1486', 'mapped', NULL, false, false),
  ('rosewood-amsterdam', 'NL', 'Amsterdam', 'Rosewood Amsterdam', 'Rosewood', ARRAY[]::text[], 'Rosewood Hotels & Resorts — Wikipedia (brand''s own site returned only navigation content)', 'kb_verified', NULL, '610688', 'mapped', NULL, false, false),
  ('four-seasons-bangkok-at-chao-phraya-river', 'TH', 'Bangkok', 'Four Seasons — Bangkok at Chao Phraya River', 'Four Seasons', ARRAY['Four Seasons Hotel Bangkok']::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', NULL, '320464', 'mapped', 'Sabre property returned for BKK, 23-27 Feb 2027 (chain FS). Name as Sabre shows it; confirm it is the Chao Phraya riverside property', false, false),
  ('mandarin-oriental-bangkok', 'TH', 'Bangkok', 'Mandarin Oriental, Bangkok', 'Mandarin Oriental', ARRAY['Mandarin Oriental Bangkok']::text[], 'Mandarin Oriental Hotel Group — Wikipedia (as of May 2026 per article)', 'kb_scraped', NULL, '4704', 'mapped', 'Sabre property returned for BKK, 23-27 Feb 2027 (chain MO)', false, false),
  ('amanpuri', 'TH', 'Phuket', 'Amanpuri', NULL, ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, NULL, 'not_on_sabre', NULL, false, false),
  ('anantara-layan-phuket-resort', 'TH', 'Phuket', 'Anantara Layan Phuket Resort', NULL, ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '215663', 'mapped', NULL, false, false),
  ('banyan-tree-phuket', 'TH', 'Phuket', 'Banyan Tree Phuket', NULL, ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '177', 'mapped', NULL, false, false),
  ('cassia-phuket', 'TH', 'Phuket', 'Cassia Phuket', NULL, ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '284831', 'mapped', NULL, false, false),
  ('keemala', 'TH', 'Phuket', 'Keemala', NULL, ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '282493', 'mapped', NULL, false, false),
  ('sala-phuket-resort-and-spa', 'TH', 'Phuket', 'Sala Phuket Resort And Spa', NULL, ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '105327', 'mapped', NULL, false, false),
  ('the-pavilions-phuket', 'TH', 'Phuket', 'The Pavilions Phuket', NULL, ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '197136', 'mapped', NULL, false, false),
  ('inn-on-boltwood', 'US', 'Amherst', 'Inn on Boltwood', 'Historic Hotels', ARRAY[]::text[], 'Sabre lookup', 'kb_scraped', NULL, '85888', 'mapped', NULL, false, false),
  ('four-seasons-one-dalton-street-boston', 'US', 'Boston', 'Four Seasons — One Dalton Street, Boston', 'Four Seasons', ARRAY[]::text[], 'Four Seasons — FourSeasons_Key_Property_Contacts.csv (user-supplied internal property directory, addresses parsed for country/city)', 'kb_verified', NULL, '324450', 'mapped', NULL, false, false),
  ('raffles-boston-boston', 'US', 'Massachusetts', 'Raffles Boston, Boston', NULL, ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '602481', 'mapped', NULL, false, false),
  ('six-senses-ninh-van-bay', 'VN', 'Khanh Hoa', 'Six Senses Ninh Van Bay', 'Six Senses', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', NULL, '62024', 'mapped', NULL, false, false),
  ('regent-phu-quoc', 'VN', 'Kien Giang', 'Regent Phu Quoc', 'Regent', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', NULL, '390433', 'mapped', NULL, false, false),
  ('cape-grace-a-fairmont-managed-hotel', 'ZA', 'Cape Town', 'Cape Grace, a Fairmont Managed Hotel', NULL, ARRAY['Cape Grace']::text[], 'Traveller Made', 'kb_scraped', NULL, '39504', 'mapped', 'Priced via Accor programme; commission 15%', false, false),
  ('intercontinental-table-bay-cape-town', 'ZA', 'Cape Town', 'InterContinental Table Bay Cape Town', 'InterContinental', ARRAY[]::text[], 'IHG Destined Lookbook (user-uploaded partner directory, IHG Luxury & Lifestyle brands)', 'kb_verified', NULL, '618551', 'mapped', 'Priced via IHG programme', false, false),
  ('one-only-cape-town', 'ZA', 'Cape Town', 'One&Only Cape Town', NULL, ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '105273', 'mapped', 'Commission 10%', false, false),
  ('the-silo-hotel', 'ZA', 'Cape Town', 'The Silo Hotel', 'LHW', ARRAY[]::text[], 'Traveller Made', 'kb_scraped', NULL, '397479', 'mapped', 'Commission 10%; duplicate row at 715', false, false),
  ('babylonstoren', 'ZA', 'Franschhoek', 'Babylonstoren', NULL, ARRAY[]::text[], 'Sabre search 2 Dec 2026', 'kb_scraped', NULL, NULL, 'not_on_sabre', 'Code from web; Sabre says property not allowing reservations. Check Amadeus (CPTBAB, unverified) or direct', false, false),
  ('delaire-graff-estate', 'ZA', 'Franschhoek', 'Delaire Graff Estate', NULL, ARRAY[]::text[], 'Sabre search 2 Dec 2026', 'kb_scraped', NULL, '168775', 'mapped', 'Commission 10%', false, false),
  ('la-residence', 'ZA', 'Franschhoek', 'La Residence', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_verified', NULL, '285945', 'mapped', 'Commission 10%; duplicate row at 2251', false, false),
  ('leeu-house', 'ZA', 'Franschhoek', 'Leeu House', NULL, ARRAY[]::text[], 'Sabre search 2 Dec 2026', 'kb_scraped', NULL, '618096', 'mapped', 'Alt web code 422709 not tested. Leeu Estates (separate property) web code 306872 returned nothing in Sabre; 38158 is Le Quartier Français, not Leeu', false, false),
  ('grootbos-private-nature-reserve', 'ZA', 'Gansbaai', 'Grootbos Private Nature Reserve', NULL, ARRAY[]::text[], 'Sabre search 2 Dec 2026', 'kb_scraped', NULL, NULL, 'not_on_sabre', 'Not found in Sabre or online. Check Amadeus or direct', false, false),
  ('birkenhead-house', 'ZA', 'Hermanus', 'Birkenhead House', 'LHW', ARRAY[]::text[], 'Leading Hotels of the World — lhw.com/find-a-hotel/browse-by-list', 'kb_verified', NULL, '601171', 'mapped', 'Commission 10%; duplicate row at 2245', false, false),
  ('the-marine', 'ZA', 'Hermanus', 'The Marine', NULL, ARRAY[]::text[], 'Sabre search 3 Dec 2026', 'kb_scraped', NULL, '317552', 'mapped', 'Code from web listing, confirmed in Sabre (SLH). Not found via find_hotel_codes at HDS or CPT, so look up by code. Only Premier Suite returned for 2-4 Mar 2027', false, false),
  ('the-plettenberg-hotel', 'ZA', 'Plettenberg Bay', 'The Plettenberg Hotel', NULL, ARRAY['The Plettenberg']::text[], 'Traveller Made — full partner directory (user-uploaded; travellermade_hotels.csv)', 'kb_verified', NULL, '270786', 'mapped', 'Found via city code PBZ; SLH programme; commission 10% rooms, 15% suites', false, false);

-- 7. Ensure public.properties rows exist for hotels with Sabre code / status
-- -----------------------------------------------------------------------------
INSERT INTO public.properties (
  name, external_key, brand, city, country, region,
  kb_country_id, kb_city_id, aliases, sabre_status, sabre_checked_at, active
)
SELECT DISTINCT ON (e.id)
  e.name,
  e.external_key,
  e.brand,
  ci.name,
  co.name,
  rg.name,
  co.id,
  ci.id,
  e.aliases,
  COALESCE(s.sabre_status, 'unchecked'),
  CASE WHEN s.sabre_status IS NOT NULL THEN now() ELSE NULL END,
  true
FROM _atlas_hotels_stage s
JOIN public.kb_countries co ON co.country_code = s.country_code
LEFT JOIN public.kb_regions rg ON rg.id = co.region_id
JOIN public.kb_entities e
  ON e.entity_type = 'hotel'
 AND (e.external_key = s.external_key OR (e.country_id = co.id AND lower(trim(e.name)) = lower(trim(s.hotel_name))))
LEFT JOIN public.kb_cities ci ON ci.id = e.city_id
WHERE (s.sabre_code IS NOT NULL OR s.sabre_status IS NOT NULL)
  AND e.property_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.properties p
    WHERE (e.external_key IS NOT NULL AND p.external_key = e.external_key)
       OR (p.kb_country_id = co.id AND lower(trim(p.name)) = lower(trim(e.name)))
  )
ON CONFLICT DO NOTHING;

UPDATE public.kb_entities e
SET
  property_id = p.id,
  updated_at = now()
FROM public.properties p
WHERE e.entity_type = 'hotel'
  AND e.property_id IS NULL
  AND (
    (e.external_key IS NOT NULL AND p.external_key = e.external_key)
    OR (p.kb_country_id = e.country_id AND lower(trim(p.name)) = lower(trim(e.name)))
  );

-- -----------------------------------------------------------------------------
-- 8. Insert confirmed Sabre codes (NEVER overwrites existing DB Sabre codes)
--    Skip a code already used by another property. If Excel repeats a code,
--    keep the kb_verified hotel.
-- -----------------------------------------------------------------------------
INSERT INTO public.property_supplier_codes (
  property_id, supplier_key, supplier_property_code, meta, active
)
SELECT
  picked.property_id,
  'sabre',
  picked.sabre_code,
  jsonb_build_object('source', 'atlas_kb_excel_sync', 'notes', picked.sabre_notes),
  true
FROM (
  SELECT DISTINCT ON (lower(trim(s.sabre_code)))
    e.property_id,
    s.sabre_code,
    s.sabre_notes
  FROM _atlas_hotels_stage s
  JOIN public.kb_countries co ON co.country_code = s.country_code
  JOIN public.kb_entities e
    ON e.entity_type = 'hotel'
   AND (e.external_key = s.external_key OR (e.country_id = co.id AND lower(trim(e.name)) = lower(trim(s.hotel_name))))
  WHERE s.sabre_code IS NOT NULL
    AND e.property_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.property_supplier_codes c
      WHERE c.supplier_key = 'sabre'
        AND c.active = true
        AND lower(trim(c.supplier_property_code)) = lower(trim(s.sabre_code))
    )
  ORDER BY
    lower(trim(s.sabre_code)),
    (s.kb_tier = 'kb_verified') DESC,
    e.external_key,
    e.id
) picked
ON CONFLICT (property_id, supplier_key) DO NOTHING;

UPDATE public.properties p
SET
  sabre_status = 'mapped',
  sabre_checked_at = COALESCE(p.sabre_checked_at, now()),
  updated_at = now()
WHERE p.sabre_status <> 'mapped'
  AND EXISTS (
    SELECT 1 FROM public.property_supplier_codes c
    WHERE c.property_id = p.id AND c.supplier_key = 'sabre' AND c.active = true
  );

UPDATE public.properties p
SET
  sabre_status = 'unchecked',
  updated_at = now()
FROM _atlas_hotels_stage s
JOIN public.kb_countries co ON co.country_code = s.country_code
JOIN public.kb_entities e
  ON e.entity_type = 'hotel'
 AND (e.external_key = s.external_key OR (e.country_id = co.id AND lower(trim(e.name)) = lower(trim(s.hotel_name))))
WHERE e.property_id = p.id
  AND s.sabre_code IS NOT NULL
  AND p.sabre_status = 'mapped'
  AND NOT EXISTS (
    SELECT 1 FROM public.property_supplier_codes c
    WHERE c.property_id = p.id AND c.supplier_key = 'sabre' AND c.active = true
  );

UPDATE public.properties p
SET
  sabre_status = 'not_on_sabre',
  sabre_checked_at = COALESCE(p.sabre_checked_at, now()),
  updated_at = now()
FROM _atlas_hotels_stage s
JOIN public.kb_countries co ON co.country_code = s.country_code
JOIN public.kb_entities e
  ON e.entity_type = 'hotel'
 AND (e.external_key = s.external_key OR (e.country_id = co.id AND lower(trim(e.name)) = lower(trim(s.hotel_name))))
WHERE e.property_id = p.id
  AND s.sabre_status = 'not_on_sabre'
  AND p.sabre_status = 'unchecked';

-- -----------------------------------------------------------------------------
-- 9. Sync properties geography (kb_city_id, kb_country_id, city, country, region)
-- -----------------------------------------------------------------------------
UPDATE public.properties p
SET
  kb_country_id = COALESCE(p.kb_country_id, e.country_id),
  kb_city_id = COALESCE(p.kb_city_id, e.city_id),
  country = COALESCE(NULLIF(trim(p.country), ''), co.name),
  city = COALESCE(NULLIF(trim(p.city), ''), ci.name),
  region = COALESCE(NULLIF(trim(p.region), ''), rg.name),
  updated_at = now()
FROM public.kb_entities e
LEFT JOIN public.kb_countries co ON co.id = e.country_id
LEFT JOIN public.kb_cities ci ON ci.id = e.city_id
LEFT JOIN public.kb_regions rg ON rg.id = COALESCE(e.region_id, co.region_id)
WHERE e.property_id = p.id
  AND e.entity_type = 'hotel'
  AND e.active = true
  AND (
    p.kb_country_id IS NULL
    OR (p.kb_city_id IS NULL AND e.city_id IS NOT NULL)
    OR NULLIF(trim(p.country), '') IS NULL
    OR (NULLIF(trim(p.city), '') IS NULL AND ci.name IS NOT NULL)
    OR (NULLIF(trim(p.region), '') IS NULL AND rg.name IS NOT NULL)
  );

COMMIT;

-- Verification (run after COMMIT):
SELECT
  (SELECT count(*) FROM public.properties WHERE active) AS active_properties,
  (SELECT count(*) FROM public.kb_entities WHERE entity_type = 'hotel' AND active AND property_id IS NOT NULL) AS linked_kb_hotels,
  (SELECT count(*) FROM public.property_supplier_codes WHERE supplier_key = 'sabre' AND active) AS sabre_mapped_codes,
  (SELECT count(*) FROM public.properties WHERE active AND sabre_status = 'not_on_sabre') AS not_on_sabre;

-- Duplicate active Sabre code check (must return 0 rows):
SELECT lower(trim(supplier_property_code)) AS sabre_code, count(*)
FROM public.property_supplier_codes
WHERE supplier_key = 'sabre' AND active = true
GROUP BY 1
HAVING count(*) > 1;
