-- =============================================================================
-- 055: Stamp property_contracts.benefits.included
-- =============================================================================
-- Runtime includes a benefit group only when included is true, requires is empty,
-- and the stay meets min_nights. Missing included fails closed.
-- This one-time backfill marks existing JSON so fail-closed does not hide
-- package extras that already came with the room.
-- Type names are used here only to repair unmarked historical rows. Runtime
-- classification must not match type names.
-- Re-running this file is safe: groups that already have included are left as-is.
-- =============================================================================

COMMENT ON COLUMN public.property_contracts.benefits IS
  'Dynamic benefits JSON array. Each group: type (display), included, requires, min_nights, items.';

UPDATE public.property_contracts AS c
SET benefits = COALESCE(
  (
    SELECT jsonb_agg(repaired.elem ORDER BY repaired.ord)
    FROM (
      SELECT
        e.ord,
        CASE
          WHEN jsonb_typeof(e.elem) <> 'object' THEN e.elem
          WHEN e.elem ? 'included' THEN e.elem
          ELSE e.elem || jsonb_build_object(
            'included',
            CASE
              WHEN COALESCE(NULLIF(btrim(e.elem->>'requires'), ''), '') <> '' THEN false
              WHEN lower(replace(replace(COALESCE(e.elem->>'type', ''), '-', '_'), ' ', '_'))
                IN ('honeymoon', 'anniversary', 'circuit')
                THEN false
              ELSE true
            END
          )
        END AS elem
      FROM jsonb_array_elements(c.benefits) WITH ORDINALITY AS e(elem, ord)
    ) AS repaired
  ),
  '[]'::jsonb
)
WHERE jsonb_typeof(c.benefits) = 'array'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(c.benefits) AS e(elem)
    WHERE jsonb_typeof(e.elem) = 'object'
      AND NOT (e.elem ? 'included')
  );
