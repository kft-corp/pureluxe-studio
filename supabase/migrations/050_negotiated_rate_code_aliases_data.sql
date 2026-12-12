-- =============================================================================
-- 050: Live negotiated programme codes + aliases
-- =============================================================================
-- Requires 049 (aliases column).
-- Match existing rows by supplier_key + code so UUIDs can differ by environment.
-- Existing live codes and labels stay unchanged.
-- Missing programmes are inserted only when that Sabre code is not already present.
-- Aliases are programme names, old-connector keys, and spelling variants.
-- Hotel brand names stay off this list; chain matching belongs on the hotel.
-- Re-running this file is safe.
-- =============================================================================

INSERT INTO public.negotiated_rate_codes (
  code,
  label,
  supplier_key,
  chains,
  aliases,
  notes,
  active
)
SELECT
  v.code,
  v.label,
  'sabre',
  '[]'::jsonb,
  '[]'::jsonb,
  'Live Sabre partner code',
  true
FROM (
  VALUES
    ('H01', 'Hyatt'),
    ('V8M', 'LHW Vita'),
    ('S72', 'Marriott Stars'),
    ('L72', 'Marriott Luminous')
) AS v(code, label)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.negotiated_rate_codes n
  WHERE n.supplier_key = 'sabre'
    AND lower(n.code) = lower(v.code)
);

UPDATE public.negotiated_rate_codes AS n
SET
  aliases = v.aliases,
  notes = COALESCE(NULLIF(trim(n.notes), ''), 'Live Sabre partner code'),
  active = true,
  updated_at = now()
FROM (
  VALUES
    (
      'PP6',
      '[
        "four_seasons",
        "Four Seasons",
        "Four Seasons Preferred",
        "Four Seasons Preferred Partner",
        "Four Seasons partner",
        "FS Preferred"
      ]'::jsonb
    ),
    (
      'DCD',
      '[
        "dorchester",
        "dorchester_collection",
        "Dorchester",
        "Dorchester Collection",
        "The Dorchester Collection",
        "Dorchester partner"
      ]'::jsonb
    ),
    (
      'RW1',
      '[
        "rosewood",
        "rosewood_elite",
        "Rosewood",
        "Rosewood Elite",
        "Rosewood partner"
      ]'::jsonb
    ),
    (
      'XLO',
      '[
        "ihg",
        "IHG",
        "IHG partner"
      ]'::jsonb
    ),
    (
      'PJ8',
      '[
        "peninsula",
        "Peninsula",
        "The Peninsula",
        "PenClub",
        "Peninsula PenClub",
        "Peninsula partner"
      ]'::jsonb
    ),
    (
      'FAN',
      '[
        "mandarin",
        "mandarin_oriental",
        "Mandarin",
        "Mandarin Oriental",
        "Mandarin Oriental Fan Club",
        "Fan Club",
        "MO Fan Club",
        "Mandarin Oriental partner"
      ]'::jsonb
    ),
    (
      'TLC',
      '[
        "shangri_la",
        "Shangri La",
        "Shangri-La",
        "Shangri-La partner"
      ]'::jsonb
    ),
    (
      'STP',
      '[
        "accor",
        "Accor",
        "Accor Preferred",
        "ALL Accor",
        "Accor partner"
      ]'::jsonb
    ),
    (
      'KEJ',
      '[
        "kempinski",
        "Kempinski",
        "Kempinski partner"
      ]'::jsonb
    ),
    (
      'W9E',
      '[
        "slh",
        "SLH",
        "Small Luxury Hotels",
        "Small Luxury Hotels of the World",
        "SLH partner"
      ]'::jsonb
    ),
    (
      'WMP',
      '[
        "hilton_luxury",
        "Hilton Luxury",
        "Hilton for Luxury",
        "Hilton For Luxury",
        "Hilton Luxury partner"
      ]'::jsonb
    ),
    (
      'V2M',
      '[
        "serandipians",
        "Serandipians",
        "Serandipian",
        "Serandipians partner"
      ]'::jsonb
    ),
    (
      'H01',
      '[
        "hyatt",
        "hyatt_prive",
        "Hyatt",
        "Hyatt Prive",
        "Hyatt Privé",
        "Hyatt partner"
      ]'::jsonb
    ),
    (
      'V8M',
      '[
        "lhw",
        "lhw_vita",
        "LHW",
        "LHW Vita",
        "Leading Hotels",
        "Leading Hotels of the World",
        "LHW partner"
      ]'::jsonb
    ),
    (
      'S72',
      '[
        "marriott_stars",
        "Marriott Stars",
        "Marriott Stars partner"
      ]'::jsonb
    ),
    (
      'L72',
      '[
        "marriott_luminous",
        "Marriott Luminous",
        "Marriott Luminous partner"
      ]'::jsonb
    )
) AS v(code, aliases)
WHERE n.supplier_key = 'sabre'
  AND lower(n.code) = lower(v.code);
