-- Align clients/families with PureLuxe_Clients.xlsx (agency codes, family category → tiers).
-- Safe to re-run: IF NOT EXISTS / ON CONFLICT where practical.
-- Depends on: 003 clients, 005 families, 007 client_tiers, 030 gender/dob/contact_optional.

-- =============================================================================
-- 1. client_tiers — rename legacy standard → regular; seed full Lists parity
--    Excel family_category Regular maps 1:1 to slug regular (same UUID / clients.tier_id).
-- =============================================================================

-- Existing DBs: keep the default tier row (and all clients pointing at it); only rename slug.
UPDATE public.client_tiers
SET
  slug = 'regular',
  label = 'Regular',
  description = 'Default guest service level. Excel family_category: Regular.',
  config = coalesce(config, '{}'::jsonb) || jsonb_build_object('family_category', 'Regular'),
  updated_at = now()
WHERE slug = 'standard';

INSERT INTO public.client_tiers (slug, label, rank, description, is_default, active, config)
VALUES
  (
    'regular',
    'Regular',
    1,
    'Default guest service level. Excel family_category: Regular.',
    true,
    true,
    jsonb_build_object('family_category', 'Regular')
  ),
  (
    'vip',
    'VIP',
    2,
    'Elevated service priority. Excel family_category: VIP.',
    false,
    true,
    jsonb_build_object('family_category', 'VIP')
  ),
  (
    'vvip',
    'VVIP',
    3,
    'Highest service priority. Excel family_category: VVIP.',
    false,
    true,
    jsonb_build_object('family_category', 'VVIP')
  ),
  (
    'corporate',
    'Corporate',
    4,
    'Corporate / company account servicing. Excel family_category: Corporate.',
    false,
    true,
    jsonb_build_object('family_category', 'Corporate')
  ),
  (
    'other',
    'Other',
    5,
    'Uncategorised household tier. Excel family_category: Other.',
    false,
    true,
    jsonb_build_object('family_category', 'Other')
  )
ON CONFLICT (slug) DO UPDATE
SET
  label = EXCLUDED.label,
  rank = EXCLUDED.rank,
  description = EXCLUDED.description,
  is_default = EXCLUDED.is_default,
  active = EXCLUDED.active,
  config = coalesce(public.client_tiers.config, '{}'::jsonb) || EXCLUDED.config,
  updated_at = now();

-- Safety: no leftover standard slug; point any orphan clients at regular default.
DO $$
DECLARE
  regular_id uuid;
BEGIN
  SELECT id INTO regular_id
  FROM public.client_tiers
  WHERE slug = 'regular'
  LIMIT 1;

  IF regular_id IS NOT NULL THEN
    UPDATE public.clients AS c
    SET tier_id = regular_id
    FROM public.client_tiers AS t
    WHERE c.tier_id = t.id
      AND t.slug = 'standard';

    DELETE FROM public.client_tiers WHERE slug = 'standard';
  END IF;
END $$;

-- =============================================================================
-- 2. families — agency code + category (template Families sheet)
-- =============================================================================

ALTER TABLE public.families
  ADD COLUMN IF NOT EXISTS agency_family_code text,
  ADD COLUMN IF NOT EXISTS category text;

ALTER TABLE public.families
  DROP CONSTRAINT IF EXISTS families_category_check;

ALTER TABLE public.families
  ADD CONSTRAINT families_category_check
  CHECK (
    category IS NULL
    OR category IN ('Regular', 'VIP', 'VVIP', 'Corporate', 'Other')
  );

ALTER TABLE public.families
  DROP CONSTRAINT IF EXISTS families_agency_family_code_format;

ALTER TABLE public.families
  ADD CONSTRAINT families_agency_family_code_format
  CHECK (
    agency_family_code IS NULL
    OR agency_family_code ~ '^[A-Z]{2,4}F[0-9]{6}$'
  );

COMMENT ON COLUMN public.families.agency_family_code IS
  'Desk workbook family_id, e.g. KFTF000001 / ATLF000001. Stable re-import key; not the UUID PK.';
COMMENT ON COLUMN public.families.category IS
  'Household category from Excel Lists family_category. Maps 1:1 to client_tiers.slug (Regular→regular).';

CREATE UNIQUE INDEX IF NOT EXISTS families_agency_family_code_uidx
  ON public.families (agency_family_code)
  WHERE agency_family_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS families_category_idx
  ON public.families (category)
  WHERE category IS NOT NULL;

-- =============================================================================
-- 3. clients — agency code, PAN, last verified (template Clients sheet)
-- =============================================================================

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS agency_client_code text,
  ADD COLUMN IF NOT EXISTS pan_number text,
  ADD COLUMN IF NOT EXISTS last_verified_date date;

ALTER TABLE public.clients
  DROP CONSTRAINT IF EXISTS clients_agency_client_code_format;

ALTER TABLE public.clients
  ADD CONSTRAINT clients_agency_client_code_format
  CHECK (
    agency_client_code IS NULL
    OR agency_client_code ~ '^[A-Z]{2,4}C[0-9]{6}$'
  );

COMMENT ON COLUMN public.clients.agency_client_code IS
  'Desk workbook client_id, e.g. KFTC000001 / ATLC000001. Stable re-import key; not the UUID PK.';
COMMENT ON COLUMN public.clients.pan_number IS
  'India PAN (personal or company). Sensitive — Studio import / profile only; never MCP.';
COMMENT ON COLUMN public.clients.last_verified_date IS
  'Date the client profile was last checked (Excel last_verified_date).';

CREATE UNIQUE INDEX IF NOT EXISTS clients_agency_client_code_uidx
  ON public.clients (agency_client_code)
  WHERE agency_client_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS clients_last_verified_date_idx
  ON public.clients (last_verified_date)
  WHERE last_verified_date IS NOT NULL;
