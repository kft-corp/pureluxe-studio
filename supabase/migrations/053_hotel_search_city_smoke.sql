-- =============================================================================
-- 053_hotel_search_city_smoke.sql
-- City-safe hotel name search: "London, UK" matches city London.
-- A short city name does not match a longer city that only contains it.
-- DEMO / CERT smoke names stay out of advisor search. Real hotel names stay.
-- Depends on: 024 (search_properties).
-- Safe to re-run.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.search_properties(
  q text,
  dest text DEFAULT NULL,
  lim int DEFAULT 8
)
RETURNS TABLE (
  id uuid,
  name text,
  destination text,
  city text,
  country text,
  score real,
  aliases text[],
  luxury_band text,
  style_tags text[]
)
LANGUAGE sql
STABLE
AS $$
  WITH asked AS (
    SELECT
      lower(trim(both FROM split_part(coalesce(dest, ''), ',', 1))) AS needle,
      length(trim(both FROM split_part(coalesce(dest, ''), ',', 1))) AS needle_len
  )
  SELECT
    p.id,
    p.name,
    p.destination,
    p.city,
    p.country,
    GREATEST(
      CASE WHEN lower(p.name) = lower(trim(q)) THEN 1.0 ELSE 0 END,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM unnest(p.aliases) a WHERE lower(a) = lower(trim(q))
        ) THEN 0.95
        ELSE 0
      END,
      similarity(p.name, trim(q)),
      COALESCE(
        (
          SELECT max(similarity(a, trim(q)))
          FROM unnest(p.aliases) a
        ),
        0
      )
    )::real AS score,
    p.aliases,
    d.luxury_band,
    COALESCE(d.style_tags, '{}'::text[]) AS style_tags
  FROM public.properties p
  CROSS JOIN asked
  LEFT JOIN public.kb_entities e
    ON e.property_id = p.id
   AND e.active = true
   AND e.entity_type = 'hotel'
  LEFT JOIN public.kb_hotel_details d
    ON d.entity_id = e.id
  WHERE p.active
    AND length(trim(q)) >= 2
    AND p.name !~* '\m(DEMO|CERT)\M'
    AND coalesce(p.external_key, '') !~* '^(pldemo-|sabre-cert-)'
    AND (
      dest IS NULL
      OR length(trim(dest)) = 0
      OR asked.needle_len = 0
      OR lower(trim(both FROM split_part(coalesce(p.destination, ''), ',', 1))) = asked.needle
      OR lower(trim(both FROM coalesce(p.country, ''))) = asked.needle
      OR lower(trim(both FROM split_part(coalesce(p.city, ''), ',', 1))) = asked.needle
    )
    AND (
      p.name % trim(q)
      OR p.name ILIKE '%' || trim(q) || '%'
      OR EXISTS (
        SELECT 1 FROM unnest(p.aliases) a
        WHERE lower(a) = lower(trim(q))
           OR a ILIKE '%' || trim(q) || '%'
           OR a % trim(q)
      )
    )
  ORDER BY score DESC, p.name
  LIMIT greatest(1, least(coalesce(lim, 8), 20));
$$;

COMMENT ON FUNCTION public.search_properties(text, text, int) IS
  'Ranked active hotels by name/alias (pg_trgm). City match accepts London, UK. DEMO/CERT smoke names stay out.';

GRANT EXECUTE ON FUNCTION public.search_properties(text, text, int) TO service_role;
