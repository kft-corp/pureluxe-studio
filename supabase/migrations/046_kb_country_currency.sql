-- =============================================================================
-- 046_kb_country_currency.sql
-- Add ISO 4217 native currency_code to public.kb_countries for deterministic
-- native-currency rate shopping (e.g. GB -> GBP, JP -> JPY, FR -> EUR).
-- Safe to re-run (idempotent).
-- =============================================================================

ALTER TABLE public.kb_countries
  ADD COLUMN IF NOT EXISTS currency_code text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'kb_countries_currency_code_format'
  ) THEN
    ALTER TABLE public.kb_countries
      ADD CONSTRAINT kb_countries_currency_code_format
      CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$');
  END IF;
END $$;

COMMENT ON COLUMN public.kb_countries.currency_code IS
  'Default native ISO 4217 currency code for hotels in this country (e.g. GBP, JPY, EUR).';

-- Backfill standard ISO 4217 currencies where currency_code is not yet set.
UPDATE public.kb_countries AS c
SET
  currency_code = m.currency_code,
  updated_at = now()
FROM (
  VALUES
    ('GB', 'GBP'), ('JP', 'JPY'), ('US', 'USD'), ('AE', 'AED'),
    ('FR', 'EUR'), ('IT', 'EUR'), ('ES', 'EUR'), ('DE', 'EUR'),
    ('PT', 'EUR'), ('GR', 'EUR'), ('AT', 'EUR'), ('NL', 'EUR'),
    ('BE', 'EUR'), ('IE', 'EUR'), ('FI', 'EUR'), ('MC', 'EUR'),
    ('MT', 'EUR'), ('CY', 'EUR'), ('HR', 'EUR'), ('LU', 'EUR'),
    ('CH', 'CHF'), ('SG', 'SGD'), ('HK', 'HKD'), ('AU', 'AUD'),
    ('NZ', 'NZD'), ('CA', 'CAD'), ('TH', 'THB'), ('ID', 'IDR'),
    ('IN', 'INR'), ('MV', 'USD'), ('SC', 'EUR'), ('MU', 'EUR'),
    ('ZA', 'ZAR'), ('MA', 'MAD'), ('TR', 'EUR'), ('MX', 'USD'),
    ('BR', 'BRL'), ('QA', 'QAR'), ('OM', 'OMR'), ('SA', 'SAR'),
    ('KR', 'KRW'), ('CN', 'CNY'), ('TW', 'TWD'), ('VN', 'VND'),
    ('MY', 'MYR'), ('PH', 'PHP'), ('LK', 'USD'), ('KE', 'USD'),
    ('TZ', 'USD'), ('RW', 'USD'), ('BW', 'USD'), ('NO', 'NOK'),
    ('SE', 'SEK'), ('DK', 'DKK'), ('IS', 'ISK'), ('CZ', 'CZK'),
    ('HU', 'HUF'), ('PL', 'PLN'), ('EG', 'USD'), ('JO', 'JOD')
) AS m(country_code, currency_code)
WHERE c.country_code = m.country_code
  AND c.currency_code IS NULL;
