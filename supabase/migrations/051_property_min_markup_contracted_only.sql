-- =============================================================================
-- 051: Keep min_markup_percent only on contracted hotels
-- =============================================================================
-- A hotel is contracted when it has at least one active property_contracts row.
-- Live GDS, partner, preferred, and Japan seed hotels without a contract
-- must not keep a default sell-markup floor (for example 25).
-- Contract-level floors on property_contracts are unchanged.
-- Re-running this file is safe.
-- =============================================================================

UPDATE public.properties AS p
SET min_markup_percent = NULL
WHERE p.min_markup_percent IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.property_contracts AS c
    WHERE c.property_id = p.id
      AND c.active = true
  );
