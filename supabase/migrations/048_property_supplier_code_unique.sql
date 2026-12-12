-- =============================================================================
-- 048: One active supplier code maps to one property
-- =============================================================================
-- Keep UNIQUE (property_id, supplier_key): one property still has one code
-- per supplier. This migration adds the reverse rule so the same Sabre /
-- supplier code cannot attach to two different properties.
--
-- Duplicate active codes are deactivated (kept, not deleted) before the
-- unique index is created. Prefer contracted / Excel-keyed / preferred rows.
-- =============================================================================

WITH ranked AS (
  SELECT
    c.id,
    ROW_NUMBER() OVER (
      PARTITION BY c.supplier_key, lower(trim(c.supplier_property_code))
      ORDER BY
        (p.external_key IS NOT NULL) DESC,
        p.preferred_partner DESC,
        p.active DESC,
        c.created_at ASC,
        c.id ASC
    ) AS rn
  FROM public.property_supplier_codes c
  JOIN public.properties p ON p.id = c.property_id
  WHERE c.active = true
)
UPDATE public.property_supplier_codes c
SET active = false
FROM ranked r
WHERE c.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS property_supplier_codes_active_code_uidx
  ON public.property_supplier_codes (
    supplier_key,
    lower(trim(supplier_property_code))
  )
  WHERE active = true;

COMMENT ON INDEX public.property_supplier_codes_active_code_uidx IS
  'One active supplier hotel code maps to one property. Complements UNIQUE (property_id, supplier_key).';
