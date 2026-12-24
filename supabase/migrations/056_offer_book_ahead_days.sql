-- =============================================================================
-- 056: Offer book-ahead days, and Waldorf Early Bird eligibility fields
-- =============================================================================
-- Runtime applies a percent-off offer only when stored rules pass:
-- dates, min_nights, book_by, book_ahead_days, excluded rooms, blackout_dates.
-- Notes are labels. They are not eligibility rules.
-- Re-running this file is safe: the column add is IF NOT EXISTS, and the
-- Early Bird backfill writes only when those fields are still empty.
-- =============================================================================

ALTER TABLE public.property_contract_offers
  ADD COLUMN IF NOT EXISTS book_ahead_days int;

ALTER TABLE public.property_contract_offers
  DROP CONSTRAINT IF EXISTS property_contract_offers_book_ahead_days_ok;

ALTER TABLE public.property_contract_offers
  ADD CONSTRAINT property_contract_offers_book_ahead_days_ok
  CHECK (book_ahead_days IS NULL OR book_ahead_days >= 1);

COMMENT ON COLUMN public.property_contract_offers.book_ahead_days IS
  'Book at least this many days before check-in. Null when the offer has no relative booking window.';

UPDATE public.property_contract_offers AS o
SET
  book_ahead_days = COALESCE(o.book_ahead_days, 90),
  blackout_dates = CASE
    WHEN o.blackout_dates IS NULL OR o.blackout_dates = '[]'::jsonb THEN
      '["2027-03-10","2027-03-11","2027-03-12","2027-03-13","2027-03-14","2027-03-15","2027-03-16","2027-03-17"]'::jsonb
    ELSE o.blackout_dates
  END
FROM public.properties AS p
WHERE o.property_id = p.id
  AND lower(p.name) = 'waldorf astoria maldives ithaafushi'
  AND o.name = 'Early Bird 10%'
  AND (
    o.book_ahead_days IS NULL
    OR o.blackout_dates IS NULL
    OR o.blackout_dates = '[]'::jsonb
  );
