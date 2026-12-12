-- =============================================================================
-- 052_kb_city_geo_cleanup.sql
-- Fill city-center lat/long for Atlas cities inserted without coordinates,
-- remap invalid / duplicate city rows onto a real city, then delete the junk rows.
-- Depends on: 016 (kb_cities), 021 (properties.kb_city_id, trip_legs.kb_city_id),
--             039 (latitude / longitude).
-- Safe to re-run. Geo fill only writes when latitude is still null.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Merge map: dirty or invalid city → real city
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE city_merge (
  country_code text NOT NULL,
  source_name  text NOT NULL,
  target_name  text NOT NULL,
  lat          double precision NOT NULL,
  lng          double precision NOT NULL,
  radius       numeric(8, 2) NOT NULL
) ON COMMIT DROP;

INSERT INTO city_merge (country_code, source_name, target_name, lat, lng, radius)
VALUES
  ('IT', '96100', 'Syracuse, Sicily', 37.0316, 15.2124, 25.0),
  ('DO', 'Prov Sam', 'Samaná', 19.2037, -69.3390, 25.0),
  ('US', 'Naples Beach Club', 'Naples', 26.1422, -81.7943, 25.0),
  ('TH', 'Dusit Bangkok', 'Bangkok', 13.7525, 100.4935, 25.0),
  ('SA', 'The Red Sea Destination', 'Shebara', 25.3656, 36.8950, 40.0),
  ('PW', 'Palau (cruising)', 'Koror', 7.2260, 134.1312, 25.0),
  ('IT', 'Citta Antica', 'Verona', 45.4425, 10.9857, 25.0),
  ('LK', 'Marahagama', 'Sigiriya', 7.9567, 80.7599, 25.0),
  ('BE', 'Bruxelles', 'Brussels', 50.8467, 4.3525, 25.0),
  ('CA', 'Vancouver. BC', 'Vancouver', 49.2609, -123.1140, 25.0),
  ('BR', 'Rio de Janeiro (RJ)', 'Rio de Janeiro', -22.9382, -43.4638, 25.0),
  ('MX', 'Ciudad de México', 'Mexico City', 19.4326, -99.1332, 25.0),
  ('IL', 'Tel Aviv-Yafo', 'Tel Aviv', 32.0853, 34.7818, 25.0),
  ('KH', 'Krong Siem Reap', 'Siem Reap', 13.3618, 103.8590, 25.0),
  ('VN', 'Da Nang City', 'Da Nang', 16.0685, 108.2240, 25.0),
  ('VN', 'Đa Nang', 'Da Nang', 16.0685, 108.2240, 25.0),
  ('IT', 'Florence-Candeli', 'Florence', 43.7698, 11.2556, 25.0),
  ('AU', 'Cairns QLD', 'Cairns', -16.9207, 145.7722, 25.0),
  ('GR', 'Paros Island', 'Paros', 37.0842, 25.1504, 25.0),
  ('FR', 'Courchevel 1850', 'Courchevel', 45.4141, 6.6350, 20.0),
  ('CR', 'Arenal - Alajuela', 'Arenal', 10.4717, -84.6444, 25.0),
  ('IT', 'Matera MT', 'Matera', 40.4476, 16.4736, 25.0),
  ('IT', 'Forte dei Marmi (LU)', 'Forte dei Marmi', 43.9596, 10.1699, 25.0),
  ('IT', 'Meranom South Tyrol', 'Merano', 46.6714, 11.1646, 25.0),
  ('TH', 'Chang Wat Chiang Mai', 'Chiang Mai', 18.7883, 98.9859, 25.0),
  ('TH', 'Chang Wat Chiang Rai', 'Chiang Rai', 19.7590, 99.6735, 25.0),
  ('US', 'Boston. MA', 'Boston', 42.3588, -71.0578, 25.0),
  ('US', 'San Francisco. CA', 'San Francisco', 37.7879, -122.4075, 25.0),
  ('MX', 'Playa de Carmen', 'Playa del Carmen', 20.6463, -87.0808, 25.0),
  ('BB', 'St. James, Barbados', 'St. James', 13.1856, -59.6373, 25.0),
  ('BW', 'Okavango', 'Okavango Delta', -19.9861, 23.4224, 50.0),
  ('BW', 'Okavango Delta, Maun', 'Okavango Delta', -19.9861, 23.4224, 50.0),
  ('SA', 'AMAALA, Red Sea Coast', 'Amaala', 26.6436, 36.2258, 25.0),
  ('SA', 'Shura Island, Red Sea', 'Shura Island', 25.5042, 36.9575, 40.0),
  ('GR', 'Nicolaos, Crete', 'Agios Nikolaos', 35.1906, 25.7175, 25.0),
  ('ES', 'Marbella - Malaga', 'Marbella', 36.5075, -4.8047, 25.0),
  ('MU', 'Le Morne Peninsula', 'Le Morne', -20.4541, 57.3213, 25.0),
  ('PE', 'Urubamba-Cusco', 'Urubamba', -13.2293, -72.2647, 25.0);

-- Split the invalid Peru mashup before it is deleted.
INSERT INTO city_merge (country_code, source_name, target_name, lat, lng, radius)
VALUES
  ('PE', 'Colca Canyon / Cusco', 'Cusco', -13.5171, -71.9785, 25.0),
  ('PE', 'Colca Canyon / Cusco', 'Colca Canyon', -15.6080, -71.8750, 30.0);

INSERT INTO public.kb_cities (country_id, name, latitude, longitude, default_search_radius, default_search_uom, active)
SELECT
  co.id,
  v.name,
  v.lat,
  v.lng,
  v.radius,
  'MI',
  true
FROM (
  VALUES
    ('PE', 'Cusco', -13.5171, -71.9785, 25.0),
    ('PE', 'Colca Canyon', -15.6080, -71.8750, 30.0)
) AS v(country_code, name, lat, lng, radius)
JOIN public.kb_countries co ON co.country_code = v.country_code
WHERE NOT EXISTS (
  SELECT 1
  FROM public.kb_cities c
  WHERE c.country_id = co.id
    AND lower(trim(c.name)) = lower(trim(v.name))
);

INSERT INTO public.kb_cities (country_id, name, latitude, longitude, default_search_radius, default_search_uom, active)
SELECT DISTINCT
  co.id,
  m.target_name,
  m.lat,
  m.lng,
  m.radius,
  'MI',
  true
FROM city_merge m
JOIN public.kb_countries co ON co.country_code = m.country_code
WHERE m.source_name <> 'Colca Canyon / Cusco'
  AND NOT EXISTS (
    SELECT 1
    FROM public.kb_cities c
    WHERE c.country_id = co.id
      AND lower(trim(c.name)) = lower(trim(m.target_name))
  );

UPDATE public.kb_cities c
SET
  latitude = m.lat,
  longitude = m.lng,
  default_search_radius = COALESCE(c.default_search_radius, m.radius),
  default_search_uom = COALESCE(c.default_search_uom, 'MI'),
  updated_at = now()
FROM city_merge m
JOIN public.kb_countries co ON co.country_code = m.country_code
WHERE c.country_id = co.id
  AND lower(trim(c.name)) = lower(trim(m.target_name))
  AND c.latitude IS NULL
  AND c.longitude IS NULL;

-- Peru split: Cusco hotels vs Colca hotels.
UPDATE public.kb_entities e
SET city_id = tgt.id, updated_at = now()
FROM public.kb_cities src
JOIN public.kb_countries co ON co.id = src.country_id AND co.country_code = 'PE'
JOIN public.kb_cities tgt ON tgt.country_id = co.id AND lower(trim(tgt.name)) = 'cusco'
WHERE e.city_id = src.id
  AND lower(trim(src.name)) = lower('Colca Canyon / Cusco')
  AND lower(e.name) LIKE '%cusco%';

UPDATE public.kb_entities e
SET city_id = tgt.id, updated_at = now()
FROM public.kb_cities src
JOIN public.kb_countries co ON co.id = src.country_id AND co.country_code = 'PE'
JOIN public.kb_cities tgt ON tgt.country_id = co.id AND lower(trim(tgt.name)) = lower('Colca Canyon')
WHERE e.city_id = src.id
  AND lower(trim(src.name)) = lower('Colca Canyon / Cusco');

UPDATE public.properties p
SET kb_city_id = tgt.id, city = tgt.name, updated_at = now()
FROM public.kb_cities src
JOIN public.kb_countries co ON co.id = src.country_id AND co.country_code = 'PE'
JOIN public.kb_cities tgt ON tgt.country_id = co.id AND lower(trim(tgt.name)) = 'cusco'
WHERE p.kb_city_id = src.id
  AND lower(trim(src.name)) = lower('Colca Canyon / Cusco')
  AND lower(coalesce(p.name, '')) LIKE '%cusco%';

UPDATE public.properties p
SET kb_city_id = tgt.id, city = tgt.name, updated_at = now()
FROM public.kb_cities src
JOIN public.kb_countries co ON co.id = src.country_id AND co.country_code = 'PE'
JOIN public.kb_cities tgt ON tgt.country_id = co.id AND lower(trim(tgt.name)) = lower('Colca Canyon')
WHERE p.kb_city_id = src.id
  AND lower(trim(src.name)) = lower('Colca Canyon / Cusco');

UPDATE public.trip_legs l
SET kb_city_id = tgt.id, updated_at = now()
FROM public.kb_cities src
JOIN public.kb_countries co ON co.id = src.country_id AND co.country_code = 'PE'
JOIN public.kb_cities tgt ON tgt.country_id = co.id AND lower(trim(tgt.name)) = 'cusco'
WHERE l.kb_city_id = src.id
  AND lower(trim(src.name)) = lower('Colca Canyon / Cusco')
  AND lower(coalesce(l.destination, '')) LIKE '%cusco%'
  AND lower(coalesce(l.destination, '')) NOT LIKE '%colca%';

UPDATE public.trip_legs l
SET kb_city_id = tgt.id, updated_at = now()
FROM public.kb_cities src
JOIN public.kb_countries co ON co.id = src.country_id AND co.country_code = 'PE'
JOIN public.kb_cities tgt ON tgt.country_id = co.id AND lower(trim(tgt.name)) = lower('Colca Canyon')
WHERE l.kb_city_id = src.id
  AND lower(trim(src.name)) = lower('Colca Canyon / Cusco');

-- Generic remaps for every other source city.
CREATE TEMP TABLE city_merge_ids (
  source_id uuid NOT NULL,
  target_id uuid NOT NULL,
  target_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO city_merge_ids (source_id, target_id, target_name)
SELECT src.id, tgt.id, tgt.name
FROM city_merge m
JOIN public.kb_countries co ON co.country_code = m.country_code
JOIN public.kb_cities src
  ON src.country_id = co.id
 AND lower(trim(src.name)) = lower(trim(m.source_name))
JOIN public.kb_cities tgt
  ON tgt.country_id = co.id
 AND lower(trim(tgt.name)) = lower(trim(m.target_name))
WHERE m.source_name <> 'Colca Canyon / Cusco'
  AND src.id <> tgt.id;

UPDATE public.kb_entities e
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE e.city_id = m.source_id;

UPDATE public.properties p
SET kb_city_id = m.target_id, city = m.target_name, updated_at = now()
FROM city_merge_ids m
WHERE p.kb_city_id = m.source_id;

UPDATE public.trip_legs l
SET kb_city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE l.kb_city_id = m.source_id;

UPDATE public.kb_airports a
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE a.city_id = m.source_id;

UPDATE public.kb_nearby_pois p
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE p.city_id = m.source_id;

DELETE FROM public.kb_destination_facts f
USING city_merge_ids m
WHERE f.city_id = m.source_id
  AND EXISTS (
    SELECT 1 FROM public.kb_destination_facts t WHERE t.city_id = m.target_id
  );

UPDATE public.kb_destination_facts f
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE f.city_id = m.source_id;

DELETE FROM public.kb_destination_audience_notes n
USING city_merge_ids m
WHERE n.city_id = m.source_id
  AND EXISTS (
    SELECT 1
    FROM public.kb_destination_audience_notes t
    WHERE t.city_id = m.target_id
      AND t.trip_style = n.trip_style
  );

UPDATE public.kb_destination_audience_notes n
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE n.city_id = m.source_id;

-- -----------------------------------------------------------------------------
-- 2. Delete invalid and duplicate city rows
-- These deletes run only after hotels, properties, and trip legs are remapped.
-- -----------------------------------------------------------------------------
DELETE FROM public.kb_cities c
USING city_merge_ids m
WHERE c.id = m.source_id
  AND NOT EXISTS (SELECT 1 FROM public.kb_entities e WHERE e.city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.properties p WHERE p.kb_city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.trip_legs l WHERE l.kb_city_id = c.id);

DELETE FROM public.kb_cities c
USING public.kb_countries co
WHERE c.country_id = co.id
  AND co.country_code = 'PE'
  AND lower(trim(c.name)) = lower('Colca Canyon / Cusco')
  AND NOT EXISTS (SELECT 1 FROM public.kb_entities e WHERE e.city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.properties p WHERE p.kb_city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.trip_legs l WHERE l.kb_city_id = c.id);

-- -----------------------------------------------------------------------------
-- 3. Rename dirty-but-real city labels when the clean name is free
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE city_rename (
  country_code text NOT NULL,
  old_name text NOT NULL,
  new_name text NOT NULL
) ON COMMIT DROP;

INSERT INTO city_rename (country_code, old_name, new_name)
VALUES
  ('IT', 'Lido di Camiore', 'Lido di Camaiore'),
  ('US', 'San Diego. CA', 'San Diego'),
  ('IT', 'Grossetto', 'Grosseto'),
  ('PT', 'Villa do Conde', 'Vila do Conde'),
  ('FR', 'Saint- Estèphe', 'Saint-Estèphe'),
  ('GR', 'Elounda  Crete', 'Elounda'),
  ('IT', 'Raguse, Sicily', 'Ragusa'),
  ('LC', 'Jalousle, Soufriere', 'Jalousie, Soufriere'),
  ('ME', 'Rezežici', 'Reževići'),
  ('BS', 'Gregorytown 1548, Eleuthra', 'Gregory Town, Eleuthera'),
  ('GB', 'Country Durham', 'County Durham'),
  ('ES', 'Port Soller', 'Port de Sóller'),
  ('MV', 'Kanufushi Island', 'Kanifushi Island'),
  ('MV', 'Thiladoo Island', 'Thiladhoo Island'),
  ('PE', 'Miraflores LIMA', 'Miraflores'),
  ('TR', 'Fethiye/Muğla', 'Fethiye'),
  ('ID', 'Nusa Tenggara Bar.', 'Nusa Tenggara Barat'),
  ('AG', 'St Johns', 'St. John''s'),
  ('IT', 'Erbusco Brescia', 'Erbusco'),
  ('IT', 'Matera MT', 'Matera'),
  ('AU', 'Whitsundays QLD', 'Whitsundays'),
  ('BR', 'Foz do Iguaçu - PR', 'Foz do Iguaçu'),
  ('BR', 'Mata de São João BA', 'Mata de São João'),
  ('IN', 'Alwar Rajasthan', 'Alwar'),
  ('CY', 'Kalopanayiotis, Nicosia', 'Kalopanayiotis'),
  ('ES', 'El Albir, Alicante', 'El Albir'),
  ('ES', 'Casares (Málaga)', 'Casares'),
  ('IT', 'Forte dei Marmi (LU)', 'Forte dei Marmi'),
  ('IT', 'La Thuile (AO)', 'La Thuile'),
  ('IT', 'Ortisei BZ', 'Ortisei'),
  ('IT', 'Pinzolo TN', 'Pinzolo'),
  ('IT', 'Domus de Maria SU', 'Domus de Maria'),
  ('IT', 'San Cassiano in Badia BZ', 'San Cassiano'),
  ('GR', 'Folegandros Island, Cyclades', 'Folegandros'),
  ('GR', 'Keá Island', 'Kea'),
  ('PH', 'El Nido Palawan', 'El Nido'),
  ('US', 'Canyon Point. UT', 'Canyon Point'),
  ('VN', 'Quy Nhon City', 'Quy Nhon'),
  ('VN', 'Con Dao Town', 'Con Dao'),
  ('MA', 'Oued Negro, Fnideq', 'Fnideq'),
  ('CR', 'Carillo, Sardinal', 'Carrillo'),
  ('AT', 'Gemeinde Techelsberg am Wörther See', 'Techelsberg am Wörthersee'),
  ('AT', 'Velden am Woerthersee', 'Velden am Wörthersee'),
  ('CH', 'Lugano Paradiso', 'Paradiso'),
  ('US', 'Bal Harbour - Miami Beach', 'Bal Harbour'),
  ('ES', 'Adeje - La Caleta', 'La Caleta, Adeje'),
  ('ES', 'Sotogrande (San Roque) – Cadiz', 'Sotogrande'),
  ('GR', 'Almyros Acharavi, Corfu', 'Acharavi'),
  ('CR', 'Santa Teresa de Cajon de Perez Zeledon', 'Santa Teresa, Pérez Zeledón'),
  ('DO', 'Cabrera Rio San Juan', 'Cabrera'),
  ('IT', 'Fasano – Ostuni KM87', 'Fasano'),
  ('RW', 'WESTERN PROVINCE', 'Nyungwe');

-- If the clean name already exists, merge the dirty row into it.
INSERT INTO city_merge_ids (source_id, target_id, target_name)
SELECT src.id, tgt.id, tgt.name
FROM city_rename r
JOIN public.kb_countries co ON co.country_code = r.country_code
JOIN public.kb_cities src
  ON src.country_id = co.id
 AND lower(trim(src.name)) = lower(trim(r.old_name))
JOIN public.kb_cities tgt
  ON tgt.country_id = co.id
 AND lower(trim(tgt.name)) = lower(trim(r.new_name))
WHERE src.id <> tgt.id
  AND NOT EXISTS (
    SELECT 1 FROM city_merge_ids m WHERE m.source_id = src.id
  );

UPDATE public.kb_entities e
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE e.city_id = m.source_id;

UPDATE public.properties p
SET kb_city_id = m.target_id, city = m.target_name, updated_at = now()
FROM city_merge_ids m
WHERE p.kb_city_id = m.source_id;

UPDATE public.trip_legs l
SET kb_city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE l.kb_city_id = m.source_id;

UPDATE public.kb_airports a
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE a.city_id = m.source_id;

UPDATE public.kb_nearby_pois p
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE p.city_id = m.source_id;

DELETE FROM public.kb_destination_facts f
USING city_merge_ids m
WHERE f.city_id = m.source_id
  AND EXISTS (
    SELECT 1 FROM public.kb_destination_facts t WHERE t.city_id = m.target_id
  );

UPDATE public.kb_destination_facts f
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE f.city_id = m.source_id;

DELETE FROM public.kb_destination_audience_notes n
USING city_merge_ids m
WHERE n.city_id = m.source_id
  AND EXISTS (
    SELECT 1
    FROM public.kb_destination_audience_notes t
    WHERE t.city_id = m.target_id
      AND t.trip_style = n.trip_style
  );

UPDATE public.kb_destination_audience_notes n
SET city_id = m.target_id, updated_at = now()
FROM city_merge_ids m
WHERE n.city_id = m.source_id;

DELETE FROM public.kb_cities c
USING city_merge_ids m
WHERE c.id = m.source_id
  AND NOT EXISTS (SELECT 1 FROM public.kb_entities e WHERE e.city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.properties p WHERE p.kb_city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM public.trip_legs l WHERE l.kb_city_id = c.id);

UPDATE public.kb_cities c
SET name = r.new_name, updated_at = now()
FROM city_rename r
JOIN public.kb_countries co ON co.country_code = r.country_code
WHERE c.country_id = co.id
  AND lower(trim(c.name)) = lower(trim(r.old_name))
  AND NOT EXISTS (
    SELECT 1
    FROM public.kb_cities other
    WHERE other.country_id = c.country_id
      AND other.id <> c.id
      AND lower(trim(other.name)) = lower(trim(r.new_name))
  );

UPDATE public.properties p
SET city = r.new_name, updated_at = now()
FROM city_rename r
JOIN public.kb_countries co ON co.country_code = r.country_code
JOIN public.kb_cities c
  ON c.country_id = co.id
 AND lower(trim(c.name)) = lower(trim(r.new_name))
WHERE p.kb_city_id = c.id
  AND lower(trim(coalesce(p.city, ''))) = lower(trim(r.old_name));

-- -----------------------------------------------------------------------------
-- 4. City-center coordinates for the remaining valid cities
-- -----------------------------------------------------------------------------
UPDATE public.kb_cities c
SET
  latitude = v.lat,
  longitude = v.lng,
  default_search_radius = v.radius,
  default_search_uom = 'MI',
  updated_at = now()
FROM (
  VALUES
    ('MX', 'Quintana Roo – Riviera Maya', 20.6230, -87.0748, 50.0),
    ('IT', 'Lido di Camaiore', 43.8933, 10.2287, 25.0),
    ('AT', 'Zürs am Arlberg', 47.1712, 10.1632, 25.0),
    ('PR', 'Boquerón Bay', 17.9778, -67.1653, 25.0),
    ('VN', 'Khanh Hoa', 12.2085, 109.2871, 50.0),
    ('BB', 'St. James', 13.1856, -59.6373, 25.0),
    ('TR', 'Fethiye', 36.6221, 29.1153, 25.0),
    ('GB', 'Hertfordshire', 51.7957, -0.0785, 50.0),
    ('AD', 'Grau Roig', 42.5369, 1.7018, 25.0),
    ('IT', 'Erbusco', 45.5985, 9.9722, 25.0),
    ('GB', 'Windsor Egham', 51.4350, -0.6150, 25.0),
    ('DO', 'Cabrera', 19.5806, -69.9801, 25.0),
    ('IT', 'Lake Como', 45.9396, 9.1494, 50.0),
    ('IN', 'Telangana', 17.3606, 78.4741, 50.0),
    ('KH', 'Preah Sihanouk Province', 10.6220, 103.5223, 50.0),
    ('VN', 'Quang Nam', 15.8683, 108.3503, 50.0),
    ('RO', 'Bucharest', 44.4361, 26.1027, 25.0),
    ('IN', 'Alwar', 27.4140, 76.6170, 25.0),
    ('MA', 'M''Diq', 35.6996, -5.3295, 25.0),
    ('GD', 'Grenada', 12.0535, -61.7518, 25.0),
    ('PH', 'El Nido', 11.1800, 119.3905, 25.0),
    ('ME', 'Lustica Bay', 42.3906, 18.6679, 25.0),
    ('IT', 'San Cassiano', 46.5711, 11.9321, 25.0),
    ('IN', 'Dehradun', 30.3256, 78.0437, 25.0),
    ('PE', 'Miraflores', -12.1215, -77.0259, 25.0),
    ('LU', 'Luxembourg City', 49.6116, 6.1319, 25.0),
    ('PF', 'Taha’a', -16.6308, -151.5039, 25.0),
    ('ES', 'Sardon de Duero, Valladolid', 41.6085, -4.4339, 25.0),
    ('TR', 'Ürgüp-Nevşehir', 38.5928, 34.9595, 25.0),
    ('ID', 'Kabupaten Manggarai Barat', -8.5087, 119.8870, 50.0),
    ('IT', 'Lake Como, Moltrasio', 45.8597, 9.0986, 25.0),
    ('DM', 'Cabrits', 15.5863, -61.4742, 25.0),
    ('AT', 'Lech am Arlberg', 47.2078, 10.1417, 25.0),
    ('MA', 'Fnideq', 35.8392, -5.3614, 25.0),
    ('IT', 'Riscone di Brunico', 46.7767, 11.9503, 25.0),
    ('FR', 'Saint-Estèphe', 45.2643, -0.7707, 25.0),
    ('IN', 'Rajasthan', 26.9155, 75.8190, 50.0),
    ('IE', 'Co. Galway', 53.2744, -9.0491, 50.0),
    ('IT', 'Ortigia Island, Sicily', 37.0606, 15.2947, 40.0),
    ('GB', 'Hampshire', 51.0613, -1.3132, 50.0),
    ('AU', 'Whitsundays', -20.2725, 148.7181, 50.0),
    ('BS', 'Gregory Town, Eleuthera', 25.3920, -76.5562, 25.0),
    ('CR', 'Santa Teresa, Pérez Zeledón', 9.3351, -83.5715, 25.0),
    ('US', 'San Diego', 32.7157, -117.1638, 25.0),
    ('SA', 'AlUla', 26.5589, 37.9597, 25.0),
    ('CY', 'Kalopanayiotis', 34.9919, 32.8292, 25.0),
    ('ME', 'Reževići', 42.2152, 18.9241, 25.0),
    ('NI', 'Tola-Rivas', 11.4600, -86.0200, 25.0),
    ('BW', 'Okavango Delta', -19.9861, 23.4224, 50.0),
    ('IE', 'Co. Kerry', 52.0596, -9.5053, 50.0),
    ('IT', 'Fasano', 40.8344, 17.3584, 25.0),
    ('VN', 'Con Dao', 8.7003, 106.6068, 25.0),
    ('RW', 'Nyungwe', -2.4470, 29.1040, 25.0),
    ('GB', 'County Durham', 54.7770, -1.5756, 50.0),
    ('LC', 'Jalousie, Soufriere', 13.8522, -61.0238, 25.0),
    ('PT', 'Vila do Conde', 41.3540, -8.7435, 25.0),
    ('MV', 'Noonu Atoll Randheli Island', 5.6914, 73.3407, 50.0),
    ('ES', 'Port de Sóller', 39.7956, 2.6947, 25.0),
    ('IT', 'Tuscany', 43.7698, 11.2556, 50.0),
    ('IT', 'Corrubbio di San Pietro in Cariano', 45.5071, 10.8944, 25.0),
    ('AG', 'St. Mary''s, Antigua', 17.0722, -61.8744, 25.0),
    ('MX', 'Punta Mita', 20.7814, -105.5294, 25.0),
    ('ZA', 'Gansbaai', -34.5828, 19.3522, 25.0),
    ('US', 'Canyon Point', 37.0146, -111.6111, 25.0),
    ('GR', 'Kea', 37.6167, 24.3333, 40.0),
    ('CR', 'Carrillo', 10.4819, -85.6493, 25.0),
    ('UA', 'Kiev', 50.4500, 30.5241, 25.0),
    ('GR', 'Attica', 37.9756, 23.7348, 50.0),
    ('SA', 'Amaala', 26.6436, 36.2258, 25.0),
    ('IT', 'Alto Adige', 46.6559, 11.2302, 50.0),
    ('BR', 'Mata de São João', -12.5307, -38.3009, 25.0),
    ('MY', 'Desaru', 1.5410, 104.2643, 25.0),
    ('VN', 'Quy Nhon', 13.7550, 109.1768, 25.0),
    ('MV', 'Thiladhoo Island', 5.2622, 73.1553, 50.0),
    ('TR', 'Muğla', 37.1642, 28.2624, 50.0),
    ('GR', 'Elounda', 35.2620, 25.7225, 25.0),
    ('VN', 'Thua Thien Hue Province', 16.5530, 107.6900, 50.0),
    ('PT', 'Algarve', 37.0163, -7.9352, 50.0),
    ('ES', 'El Albir', 38.5692, -0.0696, 25.0),
    ('KY', 'Seven Mile Beach', 19.3392, -81.3810, 25.0),
    ('IN', 'Maharashtra', 19.0550, 72.8692, 50.0),
    ('BH', 'Bahrain Bay', 26.2496, 50.5806, 25.0),
    ('ES', 'La Caleta, Adeje', 28.1007, -16.7555, 25.0),
    ('CH', 'Paradiso', 45.9897, 8.9462, 25.0),
    ('PT', 'Vale da Telha', 37.3131, -8.8554, 25.0),
    ('TH', 'Koh Yao Yai', 8.0321, 98.6020, 25.0),
    ('IT', 'South Tyrol, Dolomites', 46.6559, 11.2302, 50.0),
    ('IT', 'Domus de Maria', 38.9440, 8.8635, 25.0),
    ('ID', 'Nusa Tenggara Barat', -8.2669, 117.5553, 50.0),
    ('AT', 'Velden am Wörthersee', 46.6152, 14.0451, 25.0),
    ('SA', 'Diriyah', 24.7370, 46.5750, 25.0),
    ('TH', 'Phang Nga, Koh Yao', 8.1110, 98.5880, 25.0),
    ('OM', 'Musandam', 26.1841, 56.2470, 50.0),
    ('ID', 'Nusa Tenggara Timur', -8.5087, 119.8870, 50.0),
    ('ES', 'Santa Ponsa', 39.5136, 2.4786, 25.0),
    ('ES', 'Cala Sant Vicenç', 39.9200, 3.0560, 25.0),
    ('ES', 'Sotogrande', 36.2821, -5.2971, 25.0),
    ('IT', 'Cima di Porlezza', 46.0249, 9.0903, 25.0),
    ('GR', 'Halkidiki', 40.3780, 23.4425, 50.0),
    ('IT', 'Pinzolo', 46.2142, 10.7894, 25.0),
    ('IN', 'Uttarakhand', 30.1861, 78.4098, 50.0),
    ('MV', 'Noonu Atoll', 5.6661, 73.2727, 50.0),
    ('IT', 'Ortisei', 46.5752, 11.6721, 25.0),
    ('IT', 'Ragusa', 36.9257, 14.7308, 25.0),
    ('GB', 'Surrey Hills', 51.2325, -0.3307, 50.0),
    ('AT', 'Techelsberg am Wörthersee', 46.6496, 14.0897, 25.0),
    ('CN', 'Fuzhou', 26.0775, 119.2918, 25.0),
    ('FR', 'Bordeaux', 44.8412, -0.5800, 25.0),
    ('IT', 'La Thuile', 45.6971, 6.9183, 25.0),
    ('GR', 'Acharavi', 39.7938, 19.8194, 25.0),
    ('IT', 'Grosseto', 42.7751, 11.2878, 25.0),
    ('US', 'Kohala Coast', 19.9486, -155.8603, 25.0),
    ('VN', 'Kien Giang', 10.1336, 103.9840, 50.0),
    ('US', 'Amherst', 42.3732, -72.5199, 25.0),
    ('TH', 'Golden Triangle', 20.3536, 100.0813, 25.0),
    ('GR', 'Folegandros', 36.6298, 24.9144, 40.0),
    ('ES', 'La Rioja', 42.4661, -2.4397, 50.0),
    ('IT', 'Oberbozen', 46.5295, 11.4063, 25.0),
    ('BR', 'Foz do Iguaçu', -25.5304, -54.5831, 25.0),
    ('IT', 'Lake Garda', 45.6624, 10.6862, 50.0),
    ('ID', 'Jawa Tengah', -7.6080, 110.2043, 50.0),
    ('MV', 'Kanifushi Island', 5.0113, 72.9516, 50.0),
    ('MA', 'Oulad Yahia Lagraire', 30.5811, -6.1513, 25.0),
    ('GR', 'Agios Nikolaos', 35.1906, 25.7175, 25.0),
    ('GR', 'Sithonia', 40.2232, 23.6688, 50.0),
    ('US', 'Bal Harbour', 25.8918, -80.1270, 25.0),
    ('KE', 'Masai Mara', -1.4881, 35.1054, 50.0),
    ('AG', 'St. John''s', 17.1185, -61.8449, 25.0),
    ('IT', 'Selva di Val Gardena', 46.5552, 11.7601, 25.0),
    ('TR', 'Cappadocia', 38.6431, 34.8289, 50.0),
    ('SA', 'Shura Island', 25.5042, 36.9575, 40.0),
    ('QA', 'Al Ruwais', 26.1295, 51.2047, 25.0),
    ('PH', 'Surigao del Norte', 9.9038, 126.0507, 50.0),
    ('MA', 'Marrakech', 31.6258, -7.9892, 25.0),
    ('ES', 'Casares', 36.4433, -5.2729, 25.0),
    ('BL', 'St Barths', 17.8957, -62.8508, 25.0),
    ('BL', 'Saint Barthélemy', 17.8957, -62.8508, 25.0),
    ('IT', 'Lido di Camiore', 43.8933, 10.2287, 25.0),
    ('US', 'San Diego. CA', 32.7157, -117.1638, 25.0),
    ('IT', 'Grossetto', 42.7751, 11.2878, 25.0),
    ('PT', 'Villa do Conde', 41.3540, -8.7435, 25.0),
    ('FR', 'Saint- Estèphe', 45.2643, -0.7707, 25.0),
    ('GR', 'Elounda  Crete', 35.2620, 25.7225, 25.0),
    ('IT', 'Raguse, Sicily', 36.9257, 14.7308, 25.0),
    ('LC', 'Jalousle, Soufriere', 13.8522, -61.0238, 25.0),
    ('ME', 'Rezežici', 42.2152, 18.9241, 25.0),
    ('BS', 'Gregorytown 1548, Eleuthra', 25.3920, -76.5562, 25.0),
    ('GB', 'Country Durham', 54.7770, -1.5756, 50.0),
    ('ES', 'Port Soller', 39.7956, 2.6947, 25.0),
    ('MV', 'Kanufushi Island', 5.0113, 72.9516, 50.0),
    ('MV', 'Thiladoo Island', 5.2622, 73.1553, 50.0),
    ('PE', 'Miraflores LIMA', -12.1215, -77.0259, 25.0),
    ('TR', 'Fethiye/Muğla', 36.6221, 29.1153, 25.0),
    ('ID', 'Nusa Tenggara Bar.', -8.2669, 117.5553, 50.0),
    ('AG', 'St Johns', 17.1185, -61.8449, 25.0),
    ('IT', 'Erbusco Brescia', 45.5985, 9.9722, 25.0),
    ('AU', 'Whitsundays QLD', -20.2725, 148.7181, 50.0),
    ('BR', 'Foz do Iguaçu - PR', -25.5304, -54.5831, 25.0),
    ('BR', 'Mata de São João BA', -12.5307, -38.3009, 25.0),
    ('IN', 'Alwar Rajasthan', 27.4140, 76.6170, 25.0),
    ('CY', 'Kalopanayiotis, Nicosia', 34.9919, 32.8292, 25.0),
    ('ES', 'El Albir, Alicante', 38.5692, -0.0696, 25.0),
    ('ES', 'Casares (Málaga)', 36.4433, -5.2729, 25.0),
    ('IT', 'La Thuile (AO)', 45.6971, 6.9183, 25.0),
    ('IT', 'Ortisei BZ', 46.5752, 11.6721, 25.0),
    ('IT', 'Pinzolo TN', 46.2142, 10.7894, 25.0),
    ('IT', 'Domus de Maria SU', 38.9440, 8.8635, 25.0),
    ('IT', 'San Cassiano in Badia BZ', 46.5711, 11.9321, 25.0),
    ('GR', 'Folegandros Island, Cyclades', 36.6298, 24.9144, 25.0),
    ('GR', 'Keá Island', 37.6167, 24.3333, 25.0),
    ('PH', 'El Nido Palawan', 11.1800, 119.3905, 25.0),
    ('US', 'Canyon Point. UT', 37.0146, -111.6111, 25.0),
    ('VN', 'Quy Nhon City', 13.7550, 109.1768, 25.0),
    ('VN', 'Con Dao Town', 8.7003, 106.6068, 25.0),
    ('MA', 'Oued Negro, Fnideq', 35.8392, -5.3614, 25.0),
    ('CR', 'Carillo, Sardinal', 10.4819, -85.6493, 25.0),
    ('AT', 'Gemeinde Techelsberg am Wörther See', 46.6496, 14.0897, 25.0),
    ('AT', 'Velden am Woerthersee', 46.6152, 14.0451, 25.0),
    ('CH', 'Lugano Paradiso', 45.9897, 8.9462, 25.0),
    ('US', 'Bal Harbour - Miami Beach', 25.8918, -80.1270, 25.0),
    ('ES', 'Adeje - La Caleta', 28.1007, -16.7555, 25.0),
    ('ES', 'Sotogrande (San Roque) – Cadiz', 36.2821, -5.2971, 25.0),
    ('GR', 'Almyros Acharavi, Corfu', 39.7938, 19.8194, 25.0),
    ('CR', 'Santa Teresa de Cajon de Perez Zeledon', 9.3351, -83.5715, 25.0),
    ('DO', 'Cabrera Rio San Juan', 19.5806, -69.9801, 25.0),
    ('IT', 'Fasano – Ostuni KM87', 40.8344, 17.3584, 25.0),
    ('RW', 'WESTERN PROVINCE', -2.4470, 29.1040, 25.0),
    ('PE', 'Cusco', -13.5171, -71.9785, 25.0),
    ('PE', 'Colca Canyon', -15.6080, -71.8750, 30.0)
) AS v(country_code, city_name, lat, lng, radius)
JOIN public.kb_countries co ON co.country_code = v.country_code
WHERE c.country_id = co.id
  AND lower(trim(c.name)) = lower(trim(v.city_name))
  AND c.latitude IS NULL
  AND c.longitude IS NULL;

COMMIT;

-- Verification
SELECT
  count(*) FILTER (WHERE active) AS active_cities,
  count(*) FILTER (WHERE active AND latitude IS NOT NULL AND longitude IS NOT NULL) AS with_geo,
  count(*) FILTER (WHERE active AND (latitude IS NULL OR longitude IS NULL)) AS missing_geo
FROM public.kb_cities;

SELECT co.country_code, c.name
FROM public.kb_cities c
JOIN public.kb_countries co ON co.id = c.country_id
WHERE c.active = true
  AND (c.latitude IS NULL OR c.longitude IS NULL)
ORDER BY co.country_code, c.name;
